// Real-world geometry for the street map. Mirrors lib/map.js, but in
// longitude/latitude: stops carry `lng`/`lat`, and each route has a `geoPath`
// (stop ids and [lng, lat] road points, in the same order as its diagram path).
import { getStop } from './planner.js';

const EARTH = 6371008.8; // metres
const RAD = Math.PI / 180;

export const hasGeo = (network) => Boolean(network?.routes?.length)
  && network.routes.every((r) => Array.isArray(r.geoPath) && r.geoPath.length >= 2)
  && network.stops.every((s) => Number.isFinite(s.lng) && Number.isFinite(s.lat));

export function metres(a, b) {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Compass bearing from a to b, in degrees clockwise from north.
export function bearing(a, b) {
  const y = Math.sin((b[0] - a[0]) * RAD) * Math.cos(b[1] * RAD);
  const x = Math.cos(a[1] * RAD) * Math.sin(b[1] * RAD) - Math.sin(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.cos((b[0] - a[0]) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

const entryPoint = (entry) => {
  if (Array.isArray(entry)) return entry;
  const stop = getStop(entry);
  return [stop.lng, stop.lat];
};

export const geoPoints = (entries) => entries.map(entryPoint);

export function routeLine(route) {
  const points = geoPoints(route.geoPath);
  return route.loop ? points.concat([points[0]]) : points;
}

// Road points between two neighbouring stops of a route, in travel order.
function between(route, fromId, toId) {
  const path = route.geoPath;
  const a = path.indexOf(fromId);
  const b = path.indexOf(toId);
  if (a === -1 || b === -1) return [entryPoint(fromId), entryPoint(toId)];
  if (!route.loop) {
    const slice = path.slice(Math.min(a, b), Math.max(a, b) + 1);
    return geoPoints(a <= b ? slice : slice.reverse());
  }
  const walk = (step) => {
    const entries = [path[a]];
    let i = a;
    while (i !== b) {
      i = (i + step + path.length) % path.length;
      if (i !== b && !Array.isArray(path[i])) return null;
      entries.push(path[i]);
    }
    return geoPoints(entries);
  };
  return walk(1) || walk(-1) || [entryPoint(fromId), entryPoint(toId)];
}

// A polyline with cumulative distances, so any point along it can be found fast.
export function measured(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + metres(points[i - 1], points[i]));
  return { points, cum, length: cum[cum.length - 1] };
}

export function pointAlong(line, distance) {
  const { points, cum, length } = line;
  if (points.length === 1) return { point: points[0], bearing: 0 };
  const d = Math.max(0, Math.min(length, distance));
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const span = cum[hi] - cum[lo] || 1;
  const t = (d - cum[lo]) / span;
  const a = points[lo];
  const b = points[hi];
  return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], bearing: bearing(a, b) };
}

// The road a whole run follows (one direction, end to end), with the distance
// at which each stop is reached. buildDirections() makes new objects every time, so
// the cache hangs on the route itself: the same run must always return the same line,
// or shuttles would jump to each new reading instead of gliding to it.
const runCache = new WeakMap();
export function runLine(direction, stopCount) {
  const { route } = direction;
  if (!runCache.has(route)) runCache.set(route, new Map());
  const lines = runCache.get(route);
  const key = `${direction.short}|${stopCount}`;
  if (lines.has(key)) return lines.get(key);
  const ids = direction.stops.slice(0, stopCount);
  let points = [];
  const stopAt = [0];
  for (let k = 1; k < ids.length; k++) {
    const piece = between(direction.route, ids[k - 1], ids[k]);
    points = points.concat(k === 1 ? piece : piece.slice(1));
    stopAt.push(measured(points).length);
  }
  const line = { ...measured(points.length ? points : [entryPoint(ids[0])]), stopAt };
  lines.set(key, line);
  return line;
}

// Distance along the run for a live reading: between stop i and i+1, `progress` of the way.
export function distanceAt(line, stopIndex, progress) {
  const i = Math.min(stopIndex, line.stopAt.length - 1);
  const start = line.stopAt[i];
  const end = line.stopAt[Math.min(i + 1, line.stopAt.length - 1)];
  return start + (end - start) * Math.max(0, Math.min(1, progress));
}

// Road points for one leg of a planned journey.
export function legLine(leg) {
  const ids = leg.direction.stops.slice(leg.fromIndex, leg.toIndex + 1);
  let points = [];
  for (let k = 1; k < ids.length; k++) {
    const piece = between(leg.route, ids[k - 1], ids[k]);
    points = points.concat(k === 1 ? piece : piece.slice(1));
  }
  return points;
}

export function bounds(points) {
  let w = Infinity; let s = Infinity; let e = -Infinity; let n = -Infinity;
  for (const [x, y] of points) {
    if (x < w) w = x; if (x > e) e = x;
    if (y < s) s = y; if (y > n) n = y;
  }
  return [[w, s], [e, n]];
}
