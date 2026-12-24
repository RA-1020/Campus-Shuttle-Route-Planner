// The campus roads shuttles may use (seed/roads.json, from OpenStreetMap by seed/geo-tools).
// Walking-only roads and lanes inside Indus Loop are not in it. The admin editor uses it to put
// stops on a road and to draw a route along the roads instead of straight across buildings.
import fs from 'node:fs';
import { metres } from '../../seed/geo-check.js';

const MAIN = new Set(['minor', 'tertiary', 'primary']); // shuttles stop on these, not on back lanes
let graph;

// Read once, the first time an admin saves something.
function load() {
  if (graph) return graph;
  const { costs, points, edges } = JSON.parse(fs.readFileSync(new URL('../../seed/roads.json', import.meta.url), 'utf8'));
  const next = points.map(() => []);
  for (const [a, b, kind] of edges) {
    const cost = metres(points[a], points[b]) * (costs[kind] || 6);
    next[a].push([b, cost]);
    next[b].push([a, cost]);
  }
  graph = { points, edges, next, costs };
  return graph;
}

// The nearest point on a road: { at: [lng, lat], away: metres, edge }.
export function nearestRoad(p, { anyRoad = false } = {}) {
  const { points, edges } = load();
  const squash = Math.cos((p[1] * Math.PI) / 180);
  let best = null;
  for (const edge of edges) {
    if (!anyRoad && !MAIN.has(edge[2])) continue;
    const [A, B] = [points[edge[0]], points[edge[1]]];
    const ax = (B[0] - A[0]) * squash;
    const ay = B[1] - A[1];
    const along = ((p[0] - A[0]) * squash * ax + (p[1] - A[1]) * ay) / (ax * ax + ay * ay || 1);
    const t = Math.max(0, Math.min(1, along));
    const at = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
    const away = metres(p, at);
    if (!best || away < best.away) best = { at: at.map((v) => Number(v.toFixed(5))), away, edge };
  }
  return best;
}

// Where a stop joins the road network. Some stops sit on a lane, so any road under them counts.
function join(p) {
  const under = nearestRoad(p, { anyRoad: true });
  return under.away < 5 ? under : nearestRoad(p);
}

// Road points from one stop to the next, without the stops themselves (Dijkstra).
function leg(from, to) {
  const { points, next, costs } = load();
  const [start, end] = [join(from), join(to)];
  if (start.edge === end.edge) return [];
  const costTo = (side, node) => metres(side.at, points[node]) * (costs[side.edge[2]] || 6);
  const cost = new Map([[start.edge[0], costTo(start, start.edge[0])], [start.edge[1], costTo(start, start.edge[1])]]);
  const back = new Map();
  const done = new Set();
  let best = { cost: Infinity, node: null };
  for (;;) {
    let u = null;
    for (const [node, c] of cost) if (!done.has(node) && (u === null || c < cost.get(u))) u = node;
    if (u === null || cost.get(u) >= best.cost) break;
    done.add(u);
    if (end.edge.slice(0, 2).includes(u)) {
      const total = cost.get(u) + costTo(end, u);
      if (total < best.cost) best = { cost: total, node: u };
    }
    for (const [v, c] of next[u]) {
      if (cost.get(u) + c < (cost.get(v) ?? Infinity)) {
        cost.set(v, cost.get(u) + c);
        back.set(v, u);
      }
    }
  }
  if (best.node === null) return null;
  const path = [];
  for (let u = best.node; u !== undefined; u = back.get(u)) path.unshift(points[u]);
  // A stop that is itself a road point would otherwise appear twice.
  return path.filter((p) => metres(p, from) > 1 && metres(p, to) > 1);
}

// A route's street-map path: stop ids with the road points between them, in the shape
// Route.geoPath stores. A loop ends with the road back to its first stop.
export function roadPath(ids, position, loop) {
  const path = [];
  ids.forEach((id, i) => {
    path.push({ stop: id });
    const to = ids[i + 1] ?? (loop ? ids[0] : null);
    if (to) for (const [lng, lat] of leg(position.get(id), position.get(to)) || []) path.push({ lng, lat });
  });
  return path;
}

// Solves the 3x3 system A·x = b.
function solve(A, b) {
  const m = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < 3; i++) {
    let pivot = i;
    for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[pivot][i])) pivot = k;
    [m[i], m[pivot]] = [m[pivot], m[i]];
    if (Math.abs(m[i][i]) < 1e-9) return null;
    for (let k = 0; k < 3; k++) {
      if (k === i) continue;
      const f = m[k][i] / m[i][i];
      for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j];
    }
  }
  return m.map((row, i) => row[3] / row[i]);
}

// Where a point on the diagram probably is on the ground: the best flat mapping from diagram to
// map through all known stops, corrected by how far off that mapping is for the stops nearby.
export function estimatePosition(x, y, stops) {
  if (stops.length < 4) return null;
  const rows = stops.map((s) => [s.x / 1000, s.y / 1000, 1]);
  const fit = (key) => {
    const mid = stops.reduce((sum, s) => sum + s[key], 0) / stops.length;
    const A = [0, 1, 2].map((i) => [0, 1, 2].map((j) => rows.reduce((sum, r) => sum + r[i] * r[j], 0)));
    const b = [0, 1, 2].map((i) => rows.reduce((sum, r, n) => sum + r[i] * (stops[n][key] - mid), 0));
    const c = solve(A, b);
    if (!c) return null;
    const flat = (r) => mid + c[0] * r[0] + c[1] * r[1] + c[2];
    let off = 0;
    let weight = 0;
    stops.forEach((s, n) => {
      const w = 1 / ((s.x - x) ** 2 + (s.y - y) ** 2 + 100);
      off += w * (s[key] - flat(rows[n]));
      weight += w;
    });
    return flat([x / 1000, y / 1000, 1]) + off / weight;
  };
  const [lng, lat] = [fit('lng'), fit('lat')];
  return lng === null || lat === null ? null : [lng, lat];
}
