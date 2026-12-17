// The duty schedule: which shuttle drives which timetable run. Built from the same
// timetable the planner uses, so live shuttles match the departures riders see.
import { buildDirections, departuresFor, getConfig } from '../../../shared/planner.js';
import { networkVersion } from './network.js';

const cache = new Map();

// Directions of a route in a fixed order: 0 = forward or clockwise, 1 = back or anticlockwise.
export function directionsOf(routeId) {
  return buildDirections().filter((d) => d.route.id === routeId);
}

// A run covers one trip end to end (one lap on a loop).
export function runLength(dir) {
  return dir.route.loop ? dir.route.stops.length + 1 : dir.stops.length;
}

export function runStops(dir) {
  return dir.stops.slice(0, runLength(dir));
}

export function runMinutes(dir) {
  return dir.minutes.slice(0, runLength(dir));
}

// vehiclesByRoute: { routeId: ['RR-1', 'RR-2', ...] }
export function dutySchedule(dayKey, vehiclesByRoute) {
  const key = `${dayKey}:${networkVersion()}:${JSON.stringify(vehiclesByRoute)}`;
  if (cache.has(key)) return cache.get(key);
  const layover = getConfig().layoverMinutes ?? 2;
  const runs = [];

  for (const [routeId, fleet] of Object.entries(vehiclesByRoute)) {
    const dirs = directionsOf(routeId);
    if (!dirs.length || !fleet.length) continue;
    const route = dirs[0].route;
    const deps = departuresFor(route, dayKey);
    const pools = route.loop
      ? [fleet.filter((_, i) => i % 2 === 0), fleet.filter((_, i) => i % 2 === 1)]
      : [fleet, fleet];
    const state = new Map(fleet.map((v) => [v, { freeAt: -Infinity, at: null }]));

    const all = dirs.flatMap((dir, dirIndex) => deps.map((dep) => ({ route: routeId, dirIndex, dir, dep, duration: runMinutes(dir).at(-1) })))
      .sort((a, b) => a.dep - b.dep || a.dirIndex - b.dirIndex);

    for (const run of all) {
      const pool = pools[run.dirIndex].length ? pools[run.dirIndex] : fleet;
      const start = route.loop ? `loop${run.dirIndex}` : run.dirIndex === 0 ? 'start' : 'end';
      // One minute of slack absorbs timetable rounding (shorter layover that run).
      const ready = pool.filter((v) => state.get(v).freeAt <= run.dep + 1);
      const vehicle = ready.find((v) => state.get(v).at === start)
        || ready.find((v) => state.get(v).at === null)
        || ready[0]
        || pool.reduce((best, v) => (state.get(v).freeAt < state.get(best).freeAt ? v : best), pool[0]);
      const end = route.loop ? start : run.dirIndex === 0 ? 'end' : 'start';
      state.set(vehicle, { freeAt: run.dep + run.duration + (route.loop ? 0 : layover), at: end });
      runs.push({ ...run, vehicle, id: `${routeId}.${run.dirIndex}.${run.dep}` });
    }
  }
  cache.clear();
  cache.set(key, runs);
  return runs;
}
