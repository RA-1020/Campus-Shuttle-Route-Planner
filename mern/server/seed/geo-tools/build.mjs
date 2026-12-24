// Builds seed/geo.json from OpenStreetMap data (decoded from the OpenFreeMap tiles):
//   1. anchor each stop to its OSM landmark (three missing ones come from the diagram fit)
//   2. snap stops onto the campus road network
//   3. route each leg along real roads (shortest path), and report anything doubtful
import fs from 'node:fs';
const NETWORK_FILE = new URL('../network.json', import.meta.url);
const network = JSON.parse(fs.readFileSync(NETWORK_FILE));
const roads = JSON.parse(fs.readFileSync(new URL('.cache/campus-roads.json', import.meta.url)));
const RAD = Math.PI / 180;
const metres = (a, b) => { const dLat = (b[1] - a[1]) * RAD, dLng = (b[0] - a[0]) * RAD; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2; return 2 * 6371008.8 * Math.asin(Math.sqrt(h)); };

// OSM landmarks (lng, lat) for each stop, from the tile POIs.
const ANCHORS = {
  gate1: [72.99904, 33.64898],   // Gate 1
  gate2: [72.98058, 33.64610],   // NUST Gate no. 2
  asab: [72.98786, 33.64636],    // ASAB
  iese: [72.98903, 33.64772],    // IESE Parking
  scme: [72.99320, 33.64852],    // SCME Faculty Parking
  adm: [72.98484, 33.64467],     // Admin Block (marked by Rohaan)
  exam: [72.98385, 33.64157],    // Exam Hall (marked by Rohaan)
  conc1: [72.99024, 33.64650],   // Concordia-1
  nbs: [72.99058, 33.64444],     // NBS (parking)
  fatima: [72.99409, 33.64558],  // north end of the girls' hostels (by Zainab)
  ayesha: [72.99427, 33.64503],  // Ayesha Hostel
  maryam: [72.99470, 33.64388],  // Maryam Mess
  nstp: [72.99696, 33.64591],    // NSTP Parking
  conc3: [72.99386, 33.64186],   // C3 Cafe
  lib: [72.99254, 33.64204],     // NUST Central Library
  seecs: [72.99021, 33.64287],   // SEECS
  rumi: [72.98604, 33.64306],    // Fatima Hostels (old Rumi blocks)
  scee: [72.98531, 33.64070],    // NICE
  zakaria: [72.98630, 33.63978], // between Zakariya, Rehmat and Razi 1
  hajveri: [72.98575, 33.63918], // Hajveri Hostel
  liaquat: [72.98840, 33.64000], // Ghazali, Beruni, Attar and Liaquat hostels
  smme: [72.99046, 33.63649],    // between SNS old building and SMME workshop
  sports: [72.99562, 33.64125],  // Sports Complex
  medical: [72.99787, 33.64412], // NUST Medical Center
};

// 1. Fit lng = a*x + b*y + c, lat = d*x + e*y + f from the diagram, least squares.
function solve3(A, b) { // 3x3 normal equations
  const m = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < 3; i++) {
    let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[p][i])) p = k;
    [m[i], m[p]] = [m[p], m[i]];
    for (let k = i + 1; k < 3; k++) { const f = m[k][i] / m[i][i]; for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j]; }
  }
  const x = [0, 0, 0];
  for (let i = 2; i >= 0; i--) { let s = m[i][3]; for (let j = i + 1; j < 3; j++) s -= m[i][j] * x[j]; x[i] = s / m[i][i]; }
  return x;
}
const stops = Object.fromEntries(network.stops.map((s) => [s.id, s]));
const known = Object.keys(ANCHORS);
const fit = (k) => {
  const ATA = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; const ATb = [0, 0, 0];
  for (const id of known) { const r = [stops[id].x, stops[id].y, 1]; for (let i = 0; i < 3; i++) { ATb[i] += r[i] * ANCHORS[id][k]; for (let j = 0; j < 3; j++) ATA[i][j] += r[i] * r[j]; } }
  return solve3(ATA, ATb);
};
const [fx, fy] = [fit(0), fit(1)];
const project = (s) => [fx[0] * s.x + fx[1] * s.y + fx[2], fy[0] * s.x + fy[1] * s.y + fy[2]];
console.log('Diagram fit: distance from each landmark to where the diagram puts it (m)');
const resid = known.map((id) => [id, Math.round(metres(project(stops[id]), ANCHORS[id]))]).sort((a, b) => b[1] - a[1]);
console.log(resid.map(([id, m]) => `${id} ${m}`).join(', '));
const anchor = {};
for (const s of network.stops) anchor[s.id] = ANCHORS[s.id] || project(s);
const estimated = network.stops.filter((s) => !ANCHORS[s.id]).map((s) => s.id);
console.log('Estimated from the diagram:', estimated.map((id) => `${id} ${anchor[id].map((v) => v.toFixed(5))}`).join(', '));

// Where the building sits away from the road the shuttle uses, snap from a point on that road instead.
// These points may land on any drivable road, Scholar Avenue included (OSM tags it as a service road).
const SNAP_FROM = {
  iese: [72.9890, 33.6473],  // Indus Loop, below IESE
  conc1: [72.98965, 33.64728], // Indus Loop where the lane down to Concordia 1 starts
  maryam: [72.9942, 33.6439], // Indus Loop, beside Maryam
  lib: [72.9926, 33.6415],   // Indus Loop, south of the library
  seecs: [72.98833, 33.64262], // SEECS drop-off by Gate 16 (marked by Rohaan)
  nbs: [72.99117, 33.64509],  // NBS parking, nearest the loop's north-east side
  scee: [72.9865, 33.6411],  // the road south from the loop, by NICE
  exam: [72.98560, 33.64216], // Exam Hall drop-off at the Gate 15 junction (marked by Rohaan)
  adm: [72.98520, 33.64480],  // Admin Block drop-off on the loop (marked by Rohaan)
  scme: [72.99109, 33.64753], // SCME drop-off on the loop; shuttles don't go up to SCME (marked by Rohaan)
  smme: [72.98916, 33.63684],  // SMME & SNS pick-up and drop-off (marked by Rohaan)
  liaquat: [72.98774, 33.63994], // Ghazali, Beruni, Attar & Liaquat pick-up (marked by Rohaan)
  hajveri: [72.98765, 33.63960], // Hajveri pick-up (marked by Rohaan)
};

// Stops whose drop-off is on Indus Loop itself; shuttles don't turn off it there.
const ON_LOOP = new Set(['adm', 'asab', 'iese', 'conc1', 'nbs', 'scme', 'fatima', 'lib', 'seecs', 'rumi']);

// 2. Road graph: drivable campus roads only.
const DRIVABLE = new Set(['minor', 'service', 'tertiary', 'secondary', 'primary', 'secondary_construction', 'service_construction']);
const BOX = { w: 72.975, e: 73.004, s: 33.632, n: 33.652 };
const key = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
const nodes = new Map(); const adj = new Map();
const node = (p) => { const k = key(p); if (!nodes.has(k)) { nodes.set(k, [Number(p[0].toFixed(5)), Number(p[1].toFixed(5))]); adj.set(k, new Map()); } return k; };
// Cost per metre: shuttles keep to the main campus roads; lanes and the outer highway cost more.
const COST = { minor: 1, tertiary: 1, primary: 1.2, secondary: 3, secondary_construction: 3, service: 6, service_construction: 8 };
const cls = new Map(); // edge key -> class
const ek = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const link = (a, b, c = 'minor') => {
  if (a === b) return;
  const d = metres(nodes.get(a), nodes.get(b)) * (COST[c] || 3);
  if (adj.get(a).has(b) && adj.get(a).get(b) <= d) return;
  adj.get(a).set(b, d); adj.get(b).set(a, d); cls.set(ek(a, b), c);
};
// Closed to vehicles: Scholar Avenue is for walking only, and the circle at its end is not a road
// cars can use. OSM tags both as ordinary service roads, so they are removed here by position.
const scholarAvenue = roads.filter((f) => f.properties.named && f.properties.name === 'Scholar Avenue')
  .flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates));
const CIRCLE = { at: [72.99228, 33.64285], r: 75 };
const segDist = (p, a, b) => {
  const k = Math.cos(p[1] * RAD); const ax = (b[0] - a[0]) * k, ay = b[1] - a[1];
  const t = Math.max(0, Math.min(1, (((p[0] - a[0]) * k) * ax + (p[1] - a[1]) * ay) / (ax * ax + ay * ay || 1)));
  return metres(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
};
const nearScholar = (p) => scholarAvenue.some((l) => l.some((q, i) => i > 0 && segDist(p, l[i - 1], q) < 24));
// Inside Indus Loop the lanes lead to parkings and walkways, not through-routes, so shuttles stay
// on the loop itself and riders walk in from the nearest stop.
const loopLines = roads.filter((f) => f.properties.named && f.properties.name === 'Indus Loop')
  .flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates));
// The loop comes in pieces, so its outline is taken as the convex hull of all its points.
const loopRing = (() => {
  const pts = loopLines.flat().slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p); }
  for (const p of pts.reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
})();
const inside = ([x, y]) => {
  let c = false;
  for (let i = 0, j = loopRing.length - 1; i < loopRing.length; j = i++) {
    const [xi, yi] = loopRing[i], [xj, yj] = loopRing[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const nearLoop = (p) => loopLines.some((l) => l.some((q, i) => i > 0 && segDist(p, l[i - 1], q) < 20));
const closed = (line) => {
  const mid = line[Math.floor(line.length / 2)];
  if (metres(mid, CIRCLE.at) < CIRCLE.r || (nearScholar(line[0]) && nearScholar(line[line.length - 1]))) return true;
  return inside(mid) && !nearLoop(mid);
};
let lines = 0, closedLines = 0;
for (const f of roads) {
  if (f.properties.named || !DRIVABLE.has(f.properties.class)) continue;
  if (f.properties.access === 'no') continue;
  const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
  for (const line of parts) {
    if (!line.some(([x, y]) => x > BOX.w && x < BOX.e && y > BOX.s && y < BOX.n)) continue;
    if (closed(line)) { closedLines++; continue; }
    lines++;
    for (let i = 1; i < line.length; i++) link(node(line[i - 1]), node(line[i]), f.properties.class);
  }
}
// Tiles don't share points between roads: join any two road points within 4 m
// (junctions and tile edges), using a grid so it stays fast.
const JOIN = 6;
const cell = (p) => `${Math.floor(p[0] / 0.00005)},${Math.floor(p[1] / 0.00005)}`;
const grid = new Map();
for (const [k, p] of nodes) { const c = cell(p); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(k); }
let joins = 0;
for (const [k, p] of nodes) {
  const [cx, cy] = cell(p).split(',').map(Number);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    for (const o of grid.get(`${cx + dx},${cy + dy}`) || []) {
      if (o <= k || adj.get(k).has(o)) continue;
      if (metres(p, nodes.get(o)) < JOIN) { link(k, o); joins++; }
    }
  }
}
console.log('junction joins:', joins);

// Simplified tiles can drop the point where one road meets the middle of another:
// split the other road at that point.
const segs = [];
for (const [a, nbrs] of adj) for (const [b] of nbrs) if (a < b) segs.push([a, b]);
const kx0 = Math.cos(33.64 * RAD);
function nearestOnSegment(p, A, B) {
  const ax = (B[0] - A[0]) * kx0, ay = B[1] - A[1];
  const t = Math.max(0, Math.min(1, (((p[0] - A[0]) * kx0) * ax + (p[1] - A[1]) * ay) / (ax * ax + ay * ay || 1)));
  return { t, q: [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t] };
}
let splits = 0;
for (const k of [...adj.keys()]) {
  if (adj.get(k).size !== 1) continue; // only loose ends
  const p = nodes.get(k);
  let best = null;
  for (const [a, b] of segs) {
    if (a === k || b === k || !adj.get(a).has(b)) continue;
    const { t, q } = nearestOnSegment(p, nodes.get(a), nodes.get(b));
    const d = metres(p, q);
    if (d < 14 && (!best || d < best.d)) best = { d, q, a, b, t };
  }
  if (!best) continue;
  if (best.t <= 0.001 || best.t >= 0.999) { // nearest point is an existing road point
    const end = best.t <= 0.001 ? best.a : best.b;
    if (end !== k && !adj.get(k).has(end)) { link(k, end, cls.get(ek(best.a, best.b)) || 'minor'); splits++; }
    continue;
  }
  const c = cls.get(ek(best.a, best.b)) || 'minor';
  const m = node(best.q);
  adj.get(best.a).delete(best.b); adj.get(best.b).delete(best.a);
  link(best.a, m, c); link(m, best.b, c); link(k, m, c);
  segs.push([best.a, m], [m, best.b]);
  splits++;
}
console.log('T-junction splits:', splits);
{
  const list = []; for (const [a, n] of adj) for (const [b] of n) if (a < b) list.push([a, b]);
  const P = (k) => { const p = nodes.get(k); return [p[0] * kx0, p[1]]; };
  let crossings = 0;
  for (let i = 0; i < list.length; i++) {
    const [a, b] = list[i]; if (!adj.get(a).has(b)) continue;
    const A = P(a), B = P(b);
    for (let j = i + 1; j < list.length; j++) {
      const [c, d] = list[j]; if (a === c || a === d || b === c || b === d || !adj.get(c).has(d)) continue;
      const C = P(c), D = P(d);
      const den = (B[0] - A[0]) * (D[1] - C[1]) - (B[1] - A[1]) * (D[0] - C[0]); if (!den) continue;
      const t = ((C[0] - A[0]) * (D[1] - C[1]) - (C[1] - A[1]) * (D[0] - C[0])) / den;
      const u = ((C[0] - A[0]) * (B[1] - A[1]) - (C[1] - A[1]) * (B[0] - A[0])) / den;
      if (t <= 0.01 || t >= 0.99 || u <= 0.01 || u >= 0.99) continue;
      const pa = nodes.get(a), pb = nodes.get(b);
      const m = node([pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]);
      const c1 = cls.get(ek(a, b)), c2 = cls.get(ek(c, d));
      adj.get(a).delete(b); adj.get(b).delete(a); adj.get(c).delete(d); adj.get(d).delete(c);
      link(a, m, c1); link(m, b, c1); link(c, m, c2); link(m, d, c2);
      list.push([a, m], [m, b], [c, m], [m, d]);
      crossings++;
      break;
    }
  }
  console.log('crossings joined:', crossings);
}
// Connected pieces, for diagnosis.
const seen = new Set(); const sizes = [];
for (const k of adj.keys()) { if (seen.has(k)) continue; let n = 0; const st = [k]; seen.add(k); while (st.length) { const u = st.pop(); n++; for (const [v] of adj.get(u)) if (!seen.has(v)) { seen.add(v); st.push(v); } } sizes.push(n); }
sizes.sort((x, y) => y - x); console.log('largest pieces:', sizes.slice(0, 5));
console.log('Road graph:', lines, 'lines,', nodes.size, 'points;', closedLines, 'closed lines left out');

// Gaps the tile simplification opened where the map itself shows the roads meeting.
const BRIDGES = [];
for (const [p, q] of BRIDGES) {
  const near = (x) => { let b = null; for (const [k, v] of nodes) { const d = metres(x, v); if (!b || d < b.d) b = { d, k }; } return b; };
  const a = near(p), b = near(q);
  if (a.d > 6 || b.d > 6) throw new Error(`bridge ${JSON.stringify(p)} is not on a road (${Math.round(a.d)} m, ${Math.round(b.d)} m)`);
  link(a.k, b.k, 'service');
  console.log('bridge', Math.round(metres(nodes.get(a.k), nodes.get(b.k))), 'm');
}

// Connected pieces; stops may only snap onto the main one.
const comp = new Map();
{
  let c = 0;
  for (const k of adj.keys()) { if (comp.has(k)) continue; const st = [k]; comp.set(k, c); while (st.length) { const u = st.pop(); for (const [v] of adj.get(u)) if (!comp.has(v)) { comp.set(v, c); st.push(v); } } c++; }
}
if (process.env.DUMP) { const edges = []; for (const [a, n] of adj) for (const [b] of n) if (a < b) edges.push([nodes.get(a), nodes.get(b), comp.get(a), cls.get(ek(a, b))]); fs.writeFileSync(new URL('.cache/graph.json', import.meta.url), JSON.stringify({ edges, ends: [...adj].filter(([, n]) => n.size === 1).map(([k]) => nodes.get(k)) })); }
const sizeOf = new Map(); for (const c of comp.values()) sizeOf.set(c, (sizeOf.get(c) || 0) + 1);
const mainComp = [...sizeOf].sort((x, y) => y[1] - x[1])[0][0];
if (process.env.GAPS) {
  for (const [c, n] of [...sizeOf].sort((x, y) => y[1] - x[1]).slice(1, 6)) {
    let best = null;
    for (const [k, ck] of comp) { if (ck !== c) continue; for (const [m, cm] of comp) { if (cm !== mainComp) continue; const d = metres(nodes.get(k), nodes.get(m)); if (!best || d < best.d) best = { d, k, m }; } }
    console.log('piece', n, 'nodes: nearest to main', Math.round(best.d), 'm at', best.k, '->', best.m);
  }
}
// Snap each stop to the nearest road segment; splice a node in there.
const snapped = {};
for (const s of network.stops) {
  const p = SNAP_FROM[s.id] || anchor[s.id];
  let best = null;
  for (const [a, nbrs] of adj) for (const [b] of nbrs) {
    if (a > b) continue;
    if (comp.get(a) !== mainComp) continue;
    const main = ['minor', 'tertiary', 'primary'].includes(cls.get(ek(a, b)));
    const A = nodes.get(a), B = nodes.get(b);
    const kx = Math.cos(p[1] * RAD);
    const ax = (B[0] - A[0]) * kx, ay = B[1] - A[1];
    const t = Math.max(0, Math.min(1, (((p[0] - A[0]) * kx) * ax + (p[1] - A[1]) * ay) / (ax * ax + ay * ay || 1)));
    const q = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
    const d = metres(p, q);
    if (!main && !SNAP_FROM[s.id]) continue; // shuttles run on the main campus roads, not lanes
    if (ON_LOOP.has(s.id) && !(nearLoop(nodes.get(a)) && nearLoop(nodes.get(b)))) continue;
    const score = d;
    if (!best || score < best.score) best = { d, score, q, a, b };
  }
  const k = node(best.q);
  const c = cls.get(ek(best.a, best.b));
  if (k !== best.a && k !== best.b) { adj.get(best.a).delete(best.b); adj.get(best.b).delete(best.a); link(best.a, k, c); link(k, best.b, c); }
  snapped[s.id] = { k, at: nodes.get(k), moved: Math.round(metres(anchor[s.id], nodes.get(k))) };
}
for (const r of network.routes) { const ids = r.stops.map(([id]) => id); for (let i = 1; i < ids.length; i++) { const d = metres(snapped[ids[i - 1]].at, snapped[ids[i]].at); if (d < 40) console.log(`WARN ${r.id}: ${ids[i - 1]} and ${ids[i]} only ${Math.round(d)} m apart`); } }
console.log('Distance moved onto a road (m):', Object.entries(snapped).map(([id, s]) => `${id} ${s.moved}`).join(', '));

// The finished road map, written to seed/roads.json for the admin editor: src/lib/roads.js uses it
// to put new stops on a road and to draw new routes along the roads. Stops are already points on it.
{
  const index = new Map(); const points = []; const edges = [];
  const at = (k) => { if (!index.has(k)) { index.set(k, points.length); points.push(nodes.get(k)); } return index.get(k); };
  const reach = new Set(); const todo = [snapped[network.stops[0].id].k];
  while (todo.length) { const u = todo.pop(); if (reach.has(u)) continue; reach.add(u); todo.push(...adj.get(u).keys()); }
  for (const a of reach) for (const [b] of adj.get(a)) if (a < b) edges.push([at(a), at(b), cls.get(ek(a, b)) || 'service']);
  fs.writeFileSync(new URL('../roads.json', import.meta.url), JSON.stringify({ costs: COST, points, edges }) + '\n');
  console.log('roads.json:', points.length, 'points,', edges.length, 'edges');
}

// 3. Shortest road path between consecutive stops.
function shortest(from, to) {
  const dist = new Map([[from, 0]]); const prev = new Map(); const done = new Set();
  const queue = [[0, from]];
  while (queue.length) {
    queue.sort((x, y) => x[0] - y[0]);
    const [d, u] = queue.shift();
    if (done.has(u)) continue; done.add(u);
    if (u === to) break;
    for (const [v, w] of adj.get(u)) { const nd = d + w; if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); queue.push([nd, v]); } }
  }
  if (!dist.has(to)) return null;
  const path = [to]; while (path[0] !== from) path.unshift(prev.get(path[0]));
  let length = 0; for (let i = 1; i < path.length; i++) length += metres(nodes.get(path[i - 1]), nodes.get(path[i]));
  return { path, length };
}
const geo = { stops: Object.fromEntries(Object.entries(snapped).map(([id, s]) => [id, s.at])), routes: {} };
const report = [];
const legLengths = {}; // route id -> metres per leg, for --retime
for (const r of network.routes) {
  const ids = r.stops.map(([id]) => id);
  const legs = r.loop ? ids.map((id, i) => [id, ids[(i + 1) % ids.length], i]) : ids.slice(1).map((id, i) => [ids[i], id, i]);
  const out = [ids[0]];
  for (const [a, b, i] of legs) {
    const sp = shortest(snapped[a].k, snapped[b].k);
    if (!sp) { report.push(`${r.id}: no road from ${a} to ${b}`); out.push(b); continue; }
    const minutes = r.loop && i === ids.length - 1 ? r.lapMinutes - r.stops[i][1] : r.stops[i + 1][1] - r.stops[i][1];
    (legLengths[r.id] ||= []).push(sp.length);
    report.push(`${r.id}: ${a} → ${b} ${Math.round(sp.length)} m / ${minutes} min = ${((sp.length / 1000) / (minutes / 60)).toFixed(1)} km/h`);
    // Simplify: keep a point every ~8 m and at every bend.
    const pts = sp.path.slice(1, -1).map((k) => nodes.get(k));
    out.push(...pts, b);
  }
  if (r.loop) out.pop(); // the loop closes back to its first stop
  geo.routes[r.id] = out;
}
console.log(report.join('\n'));
fs.writeFileSync(new URL('../geo.json', import.meta.url), JSON.stringify(geo) + '\n');
console.log('points per route:', Object.fromEntries(Object.entries(geo.routes).map(([k, v]) => [k, v.length])));

// --retime: set each route's timetable minutes from the real road lengths.
// A leg takes its length at 15 km/h plus half a minute at the stop, at least one minute.
if (process.argv.includes('--retime')) {
  const SPEED_M_PER_MIN = 250, DWELL = 0.5;
  const netFile = NETWORK_FILE;
  const net = JSON.parse(fs.readFileSync(netFile));
  for (const r of net.routes) {
    const legs = legLengths[r.id].map((m) => Math.max(1, Math.round(m / SPEED_M_PER_MIN + DWELL)));
    let t = 0;
    r.stops = r.stops.map(([id], i) => { if (i > 0) t += legs[i - 1]; return [id, t]; });
    if (r.loop) r.lapMinutes = t + legs[legs.length - 1];
    console.log(r.id, r.stops.map(([id, m]) => `${id} ${m}`).join(', '), r.loop ? `| lap ${r.lapMinutes}` : '');
  }
  fs.writeFileSync(netFile, JSON.stringify(net));
}
