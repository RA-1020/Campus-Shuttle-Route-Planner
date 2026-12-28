// The live hub. Sensor readings come in (from real boxes via POST /api/telemetry,
// or from the built-in simulator), and riders get a snapshot pushed every few seconds.
import { Vehicle } from '../models/Vehicle.js';
import { StopEvent } from '../models/StopEvent.js';
import { config } from '../config.js';
import { campusTime } from './clock.js';
import { refreshNetwork } from './network.js';
import { dutySchedule, runMinutes, runStops } from './schedule.js';
import { DWELL, runStateAt, simulateRun } from './sim.js';
import { learn, loadModel, modelScore, predictSeats, saveModel } from './model.js';

export const STALE_SECONDS = 90;
const live = new Map();       // vehicle id -> latest reading and where it is in its run
const history = new Map();    // run id -> recent departures, for the model's self-check
const lastOffset = new Map(); // simulator: run id -> last minute seen, to spot departures
const sims = new Map();       // simulator: run id + date -> played-out run
const clients = new Set();
let fleet = { vehicles: new Map(), byRoute: {} };
let timers = [];

export async function loadFleet() {
  const vehicles = await Vehicle.find({ active: true }).populate('driver', 'name').sort('_id').lean();
  const map = new Map();
  const byRoute = {};
  for (const v of vehicles) {
    const seats = v.benches.reduce((s, b) => s + b.zones, 0);
    map.set(v._id, {
      id: v._id, route: v.route, benches: v.benches, seats,
      driver: v.driver ? v.driver.name : null,
      // Worked out each time it is read, so a driver's status ends on time by itself.
      get status() {
        const { state, note, until } = v.status || {};
        return !state || (until && new Date(until) < new Date()) ? { state: 'ok', note: '' } : { state, note, until };
      },
    });
    (byRoute[v.route] ||= []).push(v._id);
  }
  fleet = { vehicles: map, byRoute };
  return fleet;
}

// After a route changes, drop readings and simulated runs made for the old version.
export function resetRoute(routeId) {
  for (const [id, state] of live) if (state.route === routeId) live.delete(id);
  // Run ids are "route.direction.departure"; the simulator puts the date in front ("2026-12-21:ring.0.480").
  const ofRoute = (key) => key.slice(key.indexOf(':') + 1).startsWith(`${routeId}.`);
  for (const kept of [sims, lastOffset, history]) for (const key of kept.keys()) if (ofRoute(key)) kept.delete(key);
}

export const fleetVehicle = (id) => fleet.vehicles.get(id);
export const liveState = (id) => live.get(id);
const schedule = (dayKey) => dutySchedule(dayKey, fleet.byRoute);

function positionMinute(dir, stopIndex, progress, moving) {
  const mins = runMinutes(dir);
  if (!moving || stopIndex >= mins.length - 1) return mins[Math.min(stopIndex, mins.length - 1)];
  return mins[stopIndex] + DWELL + progress * (mins[stopIndex + 1] - mins[stopIndex] - DWELL);
}

// Finds the timetable run the shuttle is driving and how late it is.
function matchRun(vehicleId, route, dir, position, minutes, dayKey) {
  let best = null;
  for (const run of schedule(dayKey)) {
    if (run.vehicle !== vehicleId || run.route !== route || run.dirIndex !== dir) continue;
    const delay = minutes - run.dep - positionMinute(run.dir, position.stopIndex, position.progress, position.moving);
    if (delay < -3 || delay > 40) continue;
    if (!best || Math.abs(delay) < Math.abs(best.delay)) best = { run, delay };
  }
  return best;
}

// Stores a reading. Shared by the telemetry endpoint and the simulator.
export async function ingest(vehicleId, reading, now = new Date()) {
  const vehicle = fleet.vehicles.get(vehicleId);
  if (!vehicle) return { ok: false, reason: 'unknown' };
  const t = campusTime(now);
  let occupied = reading.zones.reduce((a, z) => a + (z ? 1 : 0), 0);
  let check = false;
  // Load cells under the benches catch bags left on a seat: too little weight for the zones pressed.
  if (reading.loadKg !== undefined && occupied > 0 && reading.loadKg < occupied * 30) {
    occupied = Math.min(occupied, Math.round(reading.loadKg / 65));
    check = true;
  }
  const match = matchRun(vehicleId, reading.route, reading.dir, reading, t.minutes, t.dayKey);
  const state = {
    id: vehicleId, route: reading.route, dir: reading.dir, stopIndex: reading.stopIndex,
    progress: reading.progress, moving: reading.moving, zones: reading.zones, occupied, check,
    seats: vehicle.seats, benches: vehicle.benches,
    run: match?.run.id || null, runDep: match?.run.dep ?? null,
    delay: match ? Math.max(0, Math.round(match.delay)) : null,
    at: now.toISOString(),
  };
  live.set(vehicleId, state);

  if (reading.event && match) {
    const ids = runStops(match.run.dir);
    const mins = runMinutes(match.run.dir);
    const e = reading.event;
    const doc = {
      _id: `${vehicleId}:${t.date}:${match.run.id}:${e.stopIndex}`,
      vehicle: vehicleId, route: reading.route, dir: reading.dir, stopIndex: e.stopIndex, stop: ids[e.stopIndex],
      dayKey: t.dayKey, minutes: Math.round(match.run.dep + mins[e.stopIndex]), seats: vehicle.seats,
      arrived: e.arrived, alighted: e.alighted, boarded: e.boarded, departed: e.departed,
      delay: state.delay || 0, at: now,
    };
    const { _id, ...fields } = doc;
    const inserted = await StopEvent.updateOne({ _id }, { $setOnInsert: fields }, { upsert: true });
    if (inserted.upsertedCount) {
      const past = history.get(match.run.id) || [];
      learn(doc, past);
      const path = ids.slice(e.stopIndex + 1, e.stopIndex + 4).map((stop, k) => ({
        stopIndex: e.stopIndex + 1 + k, stop, minutes: match.run.dep + mins[e.stopIndex + 1 + k],
      }));
      history.set(match.run.id, [...past.slice(-4), { stopIndex: e.stopIndex, departed: e.departed, path: path.length === 3 ? path : null }]);
    }
    state.lastEvent = { stopIndex: e.stopIndex, stop: ids[e.stopIndex] };
  }
  return { ok: true, state };
}

// The built-in simulator: plays every active run and feeds readings through ingest().
export async function simulatorTick(now = new Date()) {
  const t = campusTime(now);
  if (t.dayKey === 'weekend') return;
  const active = new Map();
  for (const run of schedule(t.dayKey)) {
    const vehicle = fleet.vehicles.get(run.vehicle);
    if (!vehicle || vehicle.status.state === 'out-of-service' || vehicle.status.state === 'breakdown') continue;
    if (t.minutes < run.dep - 1 || t.minutes > run.dep + run.duration + 12) continue;
    const key = `${t.date}:${run.id}`;
    if (!sims.has(key)) sims.set(key, simulateRun(run, t.date, t.dayKey, vehicle.seats));
    const sim = sims.get(key);
    const state = runStateAt(run, sim, t.minutes, vehicle.seats);
    if (!state) continue;
    const prev = active.get(run.vehicle);
    if (!prev || run.dep < prev.run.dep) active.set(run.vehicle, { run, sim, state, key });
  }
  for (const { run, sim, state, key } of active.values()) {
    const before = lastOffset.get(key);
    lastOffset.set(key, state.offset);
    const mins = runMinutes(run.dir);
    let event;
    if (before !== undefined) {
      const j = mins.findIndex((m) => m + DWELL > before && m + DWELL <= state.offset);
      if (j !== -1) event = sim.stops[j];
    }
    await ingest(run.vehicle, {
      route: run.route, dir: run.dirIndex, stopIndex: state.stopIndex, progress: state.progress,
      moving: state.moving, zones: state.zones,
      ...(event && { event: { stopIndex: event.stopIndex, arrived: event.arrived, alighted: event.alighted, boarded: event.boarded, departed: event.departed } }),
    }, now);
  }
  if (sims.size > 2000) sims.clear();
  if (lastOffset.size > 2000) lastOffset.clear();
}

export function snapshot(now = new Date()) {
  const t = campusTime(now);
  const vehicles = [];
  for (const state of live.values()) {
    const age = (now - new Date(state.at)) / 1000;
    if (age > 15 * 60) continue;
    const v = fleet.vehicles.get(state.id);
    if (!v) continue; // switched off since its last reading
    vehicles.push({ ...state, stale: age > STALE_SECONDS, driver: v.driver, status: v.status });
  }
  return { at: now.toISOString(), clock: { minutes: Math.floor(t.minutes), dayKey: t.dayKey, demo: t.demo }, vehicles };
}

// Upcoming shuttles at a stop with the estimated free seats and chance of a seat.
// Live shuttles start from what their sensors see now; runs that have not started
// yet start empty at their first stop. Stale sensors fall back to the same.
export function arrivalsAt(stopId, { limit = 6, horizon = 60, now = new Date() } = {}) {
  const t = campusTime(now);
  if (t.dayKey === 'weekend') return { clock: t, arrivals: [] };
  const list = [];
  for (const run of schedule(t.dayKey)) {
    const idx = runStops(run.dir).indexOf(stopId);
    const arrival = arrivalOf(run, idx, t, now, horizon);
    if (arrival) list.push(arrival);
  }
  list.sort((a, b) => a.eta - b.eta);
  return { clock: { minutes: Math.floor(t.minutes), dayKey: t.dayKey, demo: t.demo }, arrivals: list.slice(0, limit) };
}

// One run reaching its stop number `idx`, or null once it has passed or is too far off.
function arrivalOf(run, idx, t, now, horizon) {
  const ids = runStops(run.dir);
  const mins = runMinutes(run.dir);
  if (idx === -1 || idx === ids.length - 1) return null;
  const scheduled = run.dep + mins[idx];
  if (scheduled < t.minutes - 40 || scheduled > t.minutes + horizon) return null;
  const vehicle = fleet.vehicles.get(run.vehicle);
  if (!vehicle) return null;

  const state = live.get(run.vehicle);
  const isLive = state && state.run === run.id && (now - new Date(state.at)) / 1000 <= STALE_SECONDS;
  if (isLive && state.stopIndex >= idx && (state.moving || state.stopIndex > idx)) return null; // already passed
  const delay = isLive ? state.delay || 0 : 0;
  const eta = scheduled + delay - t.minutes;
  if (eta < -0.5 || eta > horizon) return null;

  const from = isLive ? state.stopIndex + 1 : 0;
  const onboard = isLive ? state.occupied : 0;
  const path = [];
  for (let k = Math.min(from, idx); k <= idx; k++) path.push({ stopIndex: k, stop: ids[k], minutes: run.dep + mins[k] });
  const seats = predictSeats({ route: run.route, dir: run.dirIndex, dayKey: t.dayKey, seats: vehicle.seats, onboard, path });
  return {
    run: run.id, vehicle: run.vehicle, route: run.route, dir: run.dirIndex, heading: run.dir.heading, short: run.dir.short,
    scheduled: Math.round(scheduled), eta: Math.max(0, Math.round(eta)), delay, live: Boolean(isLive),
    stale: Boolean(state && state.run === run.id && !isLive), onboard: isLive ? onboard : null, seats: vehicle.seats,
    expectedFree: seats.expectedFree, chance: seats.chance, status: vehicle.status, cancelled: isOut(vehicle),
  };
}

const isOut = (vehicle) => ['out-of-service', 'breakdown'].includes(vehicle.status.state);

// Which shuttle drives a timetable run today, and how it is doing on the way to one of its stops.
// Lets a planned trip follow the exact shuttle it will use. Null if there is no such run today.
export function runInfo(runId, stopId, now = new Date()) {
  const t = campusTime(now);
  if (t.dayKey === 'weekend') return null;
  const run = schedule(t.dayKey).find((r) => r.id === runId);
  const vehicle = run && fleet.vehicles.get(run.vehicle);
  if (!vehicle) return null;
  return {
    clock: { minutes: Math.floor(t.minutes), dayKey: t.dayKey, demo: t.demo },
    run: { id: run.id, vehicle: run.vehicle, route: run.route, dir: run.dirIndex, departs: run.dep, status: vehicle.status, cancelled: isOut(vehicle) },
    arrival: stopId ? arrivalOf(run, runStops(run.dir).indexOf(stopId), t, now, 24 * 60) : null,
  };
}

export function broadcast(payload = snapshot()) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) res.write(data);
}

export function subscribe(res) {
  clients.add(res);
  res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
  return () => clients.delete(res);
}

export const modelInfo = () => modelScore();

export async function startLive() {
  await refreshNetwork();
  await loadFleet();
  await loadModel();
  const tick = async () => {
    try {
      if (config.simulator) await simulatorTick();
      broadcast();
    } catch (err) {
      console.error('Live tick failed:', err.message);
    }
  };
  timers = [
    setInterval(tick, 5000),
    setInterval(() => refreshNetwork().catch(() => {}), 60_000),
    setInterval(() => saveModel().catch((e) => console.error('Model save failed:', e.message)), 30_000),
    setInterval(() => { for (const res of clients) res.write(': keep-alive\n\n'); }, 20_000),
  ];
  await tick();
}

export async function stopLive() {
  timers.forEach(clearInterval);
  timers = [];
  for (const res of clients) res.end();
  clients.clear();
  live.clear();
  history.clear();
  await saveModel().catch(() => {});
}
