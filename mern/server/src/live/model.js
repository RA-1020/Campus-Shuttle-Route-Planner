// The seat model. It learns, for each stop, direction, day type and half hour,
// what share of riders get off and how many get on, from the sensor stop events.
// To estimate seats at a stop it rolls the shuttle's current load forward through
// the stops in between, carrying the uncertainty along (see docs/MODEL.md).
import { StopStat } from '../models/StopStat.js';
import { Settings } from '../models/Network.js';
import { getStop, peakAt } from '../../../shared/planner.js';

const PRIOR_WEIGHT = 4;   // how many observations the timetable prior is worth
const MEMORY = 60;        // recent observations count more (rolling window ~ 60)
const stats = new Map();
let score = { n: 0, mae: 0, brier: 0, baselineMae: 0 };

export const slotOf = (minutes) => Math.floor(minutes / 30);
export const statKey = (route, dir, stopIndex, dayKey, minutes) => `${route}:${dir}:${stopIndex}:${dayKey}:${slotOf(minutes)}`;

function update(running, x) {
  const n = Math.min(running.n + 1, MEMORY);
  const delta = x - running.mean;
  running.mean += delta / n;
  running.m2 += delta * (x - running.mean);
  if (running.n + 1 > MEMORY) running.m2 *= (MEMORY - 1) / MEMORY;
  running.n = n;
}

const variance = (r) => (r.n > 1 ? r.m2 / (r.n - 1) : 0);

// What we assume before any data: a timetable-only guess, deliberately vague.
function prior(stopId, dayKey, minutes) {
  const kind = getStop(stopId)?.kind;
  const peak = peakAt(dayKey, minutes);
  const towardsHostel = peak?.[2] === 'hostel';
  const busySource = peak && ((peak[2] === 'class' && kind === 'hostel') || (towardsHostel && kind === 'academic'));
  return { board: busySource ? 3 : 1, boardVar: busySource ? 4 : 1.5, alight: 0.3, alightVar: 0.06 };
}

// Blends what the model has learned with the prior, weighted by how much it has seen.
export function rates(route, dir, stopIndex, stopId, dayKey, minutes) {
  const s = stats.get(statKey(route, dir, stopIndex, dayKey, minutes));
  const p = prior(stopId, dayKey, minutes);
  const blend = (r, pm, pv) => {
    const n = r?.n || 0;
    const w = n / (n + PRIOR_WEIGHT);
    const mean = w * (r?.mean ?? 0) + (1 - w) * pm;
    const v = w * (r ? variance(r) : 0) + (1 - w) * pv;
    return { mean, variance: Math.max(v, 0.05), n };
  };
  return {
    alight: blend(s?.alightShare, p.alight, p.alightVar),
    board: blend(s?.boarded, p.board, p.boardVar),
    learned: (s?.boarded.n || 0) >= PRIOR_WEIGHT,
  };
}

function normalCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

// Rolls the load forward. `path` lists the stops from the shuttle's next stop up to
// and including the rider's stop: [{ stopIndex, stop, minutes }]. `onboard` is the
// load now. Returns the expected free seats when the doors open at the last stop
// (after riders get off there) and the chance that at least one seat is free.
export function predictSeats({ route, dir, dayKey, seats, onboard, path, useModel = true }) {
  let mean = onboard;
  let v = 0;
  const target = path.at(-1);
  for (const s of path.slice(0, -1)) {
    const r = useModel ? rates(route, dir, s.stopIndex, s.stop, dayKey, s.minutes) : { alight: { mean: prior(s.stop, dayKey, s.minutes).alight, variance: 0.06 }, board: { mean: prior(s.stop, dayKey, s.minutes).board, variance: 1.5 } };
    const a = Math.min(Math.max(r.alight.mean, 0), 1);
    const kept = mean * (1 - a);
    v = v * (1 - a) ** 2 + mean * a * (1 - a) + mean * mean * r.alight.variance + r.board.variance;
    mean = Math.min(seats, kept + r.board.mean);
  }
  const r = useModel ? rates(route, dir, target.stopIndex, target.stop, dayKey, target.minutes) : { alight: { mean: prior(target.stop, dayKey, target.minutes).alight, variance: 0.06 } };
  const a = Math.min(Math.max(r.alight.mean, 0), 1);
  const free = Math.max(0, seats - mean * (1 - a));
  const sd = Math.sqrt(v * (1 - a) ** 2 + mean * a * (1 - a) + 0.25);
  const chance = Math.min(0.99, Math.max(0.01, 1 - normalCdf((0.5 - free) / sd)));
  return { expectedFree: Math.round(free * 10) / 10, chance: Math.round(chance * 100) / 100 };
}

// Learns from one stop event; also scores the forecast that could have been made
// a few stops earlier, so the model reports its own accuracy.
export function learn(event, history = []) {
  const key = statKey(event.route, event.dir, event.stopIndex, event.dayKey, event.minutes);
  let s = stats.get(key);
  if (!s) {
    s = { _id: key, alightShare: { n: 0, mean: 0, m2: 0 }, boarded: { n: 0, mean: 0, m2: 0 } };
    stats.set(key, s);
  }
  const earlier = history.find((h) => event.stopIndex - h.stopIndex === 3);
  if (earlier && earlier.path) {
    const actualFree = event.seats - (event.arrived - event.alighted);
    const forecast = predictSeats({ route: event.route, dir: event.dir, dayKey: event.dayKey, seats: event.seats, onboard: earlier.departed, path: earlier.path });
    const baseline = predictSeats({ route: event.route, dir: event.dir, dayKey: event.dayKey, seats: event.seats, onboard: earlier.departed, path: earlier.path, useModel: false });
    const n = Math.min(score.n + 1, 500);
    score = {
      n,
      mae: score.mae + (Math.abs(forecast.expectedFree - actualFree) - score.mae) / n,
      baselineMae: score.baselineMae + (Math.abs(baseline.expectedFree - actualFree) - score.baselineMae) / n,
      brier: score.brier + (((forecast.chance - (actualFree >= 1 ? 1 : 0)) ** 2) - score.brier) / n,
    };
  }
  if (event.arrived > 0) update(s.alightShare, event.alighted / event.arrived);
  // When the shuttle filled up, the riders left behind are not seen, so a full
  // departure only tells us demand was at least what boarded.
  const filled = event.departed >= event.seats;
  if (!filled || event.boarded > s.boarded.mean) update(s.boarded, event.boarded);
  s.dirty = true;
}

// Drops what was learned about a route whose stops changed.
export async function forgetRouteStats(routeId) {
  for (const key of stats.keys()) if (key.startsWith(`${routeId}:`)) stats.delete(key);
  await StopStat.deleteMany({ _id: { $regex: `^${routeId}:` } });
}

export const modelScore = () => ({ ...score, stats: stats.size });

export async function loadModel() {
  stats.clear();
  for (const doc of await StopStat.find().lean()) stats.set(doc._id, doc);
  const saved = await Settings.collection.findOne({ _id: 'model' });
  if (saved) score = saved.score;
}

export async function saveModel() {
  const dirty = [...stats.values()].filter((s) => s.dirty);
  if (dirty.length) {
    await StopStat.bulkWrite(dirty.map(({ dirty: _d, updatedAt: _u, ...s }) => ({
      replaceOne: { filter: { _id: s._id }, replacement: s, upsert: true },
    })));
    dirty.forEach((s) => { delete s.dirty; });
  }
  await Settings.collection.updateOne({ _id: 'model' }, { $set: { score } }, { upsert: true });
}

export function resetModel() {
  stats.clear();
  score = { n: 0, mae: 0, brier: 0, baselineMae: 0 };
}
