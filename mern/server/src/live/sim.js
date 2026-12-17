// Simulated riders and sensors. Stateless: a run on a given day always plays out the
// same way (seeded randomness), so the simulator can restart at any time.
// Real sensor boxes would replace this entirely; see docs/HARDWARE.md.
import { getStop, peakAt } from '../../../shared/planner.js';
import { runMinutes, runStops } from './schedule.js';

export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(rand, lambda) {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k += 1; p *= rand(); } while (p > limit);
  return k - 1;
}

function binomial(rand, n, p) {
  let k = 0;
  for (let i = 0; i < n; i++) if (rand() < p) k += 1;
  return k;
}

// Riders head to class in the morning peak and back to the hostels at lunch and 5 pm.
function rates(kind, peak) {
  const flow = peak?.[2];
  if (flow === 'class') {
    if (kind === 'hostel') return { board: 12, alight: 0.03 };
    if (kind === 'academic') return { board: 1, alight: 0.55 };
    return { board: 3, alight: 0.15 };
  }
  if (flow === 'hostel') {
    if (kind === 'academic') return { board: 11, alight: 0.05 };
    if (kind === 'hostel') return { board: 0.8, alight: 0.55 };
    return { board: 2.5, alight: 0.15 };
  }
  return {
    hostel: { board: 3.4, alight: 0.3 },
    academic: { board: 3.6, alight: 0.3 },
    facility: { board: 1.6, alight: 0.25 },
    gate: { board: 0.8, alight: 0.3 },
  }[kind] || { board: 1.5, alight: 0.3 };
}

// Plays out one run: riders on arrival, off, on, and on departure at each stop.
export function simulateRun(run, dateKey, dayKey, seats) {
  const rand = seeded(hash(`${dateKey}:${run.id}`));
  const ids = runStops(run.dir);
  const mins = runMinutes(run.dir);
  const late = Boolean(peakAt(dayKey, run.dep)) ? 0.22 : 0.07;
  const delay = rand() < late ? 2 + Math.floor(rand() * 7) : 0;

  let onboard = 0;
  const stops = ids.map((id, j) => {
    const last = j === ids.length - 1;
    const r = rates(getStop(id).kind, peakAt(dayKey, run.dep + mins[j]));
    const alighted = last ? onboard : binomial(rand, onboard, r.alight);
    const seated = onboard - alighted;
    const boarded = last ? 0 : Math.min(seats - seated, poisson(rand, r.board));
    const stop = { stopIndex: j, stop: id, minute: mins[j], arrived: onboard, alighted, boarded, departed: seated + boarded };
    onboard = stop.departed;
    return stop;
  });

  // Which zones riders sit in, so the bench display looks natural.
  const order = Array.from({ length: seats }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { delay, stops, order };
}

export const DWELL = 0.5; // minutes a shuttle waits at each stop

// Where a run's shuttle is at `minute` of the day, and what its sensors read.
export function runStateAt(run, sim, minute, seats) {
  const mins = runMinutes(run.dir);
  const offset = minute - run.dep - sim.delay;
  if (offset < -1 || offset > mins.at(-1) + DWELL) return null;

  let j = 0;
  while (j < mins.length - 1 && offset >= mins[j + 1]) j += 1;
  const atStop = offset < mins[j] + DWELL || j === mins.length - 1;
  const occupied = atStop && offset < mins[j] + DWELL / 2 ? sim.stops[j].arrived - sim.stops[j].alighted : sim.stops[j].departed;
  const gap = j < mins.length - 1 ? mins[j + 1] - mins[j] - DWELL : 1;
  const progress = atStop ? 0 : Math.min(1, Math.max(0, (offset - mins[j] - DWELL) / gap));
  const zones = Array.from({ length: seats }, () => 0);
  sim.order.slice(0, Math.max(0, occupied)).forEach((z) => { zones[z] = 1; });
  return { stopIndex: j, progress, moving: !atStop, occupied, zones, offset };
}
