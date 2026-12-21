// Checks the street-map geodata before it is used: every stop has a position on
// campus, every route visits its stops in timetable order along its road path,
// and each leg's length fits its timetable minutes at a believable shuttle speed.
const RAD = Math.PI / 180;
export function metres(a, b) {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const CAMPUS = { west: 72.96, east: 73.02, south: 33.62, north: 33.67 };
// km/h over a leg. Leg times include boarding at the stop, so a short leg can be slow.
const SPEED = { min: 2, max: 45 };

export function checkGeo(network, geo) {
  const problems = [];
  const where = new Map();
  for (const stop of network.stops) {
    const g = geo.stops[stop.id];
    if (!g) { problems.push(`${stop.id}: no position`); continue; }
    const [lng, lat] = g;
    if (!(lng > CAMPUS.west && lng < CAMPUS.east && lat > CAMPUS.south && lat < CAMPUS.north)) problems.push(`${stop.id}: position is off campus`);
    where.set(stop.id, g);
  }
  for (const route of network.routes) {
    const path = geo.routes[route.id];
    if (!Array.isArray(path) || path.length < 2) { problems.push(`${route.id}: no road path`); continue; }
    const point = (e) => (typeof e === 'string' ? where.get(e) : e);
    if (path.some((e) => typeof e === 'string' ? !where.has(e) : !(Array.isArray(e) && e.length === 2))) {
      problems.push(`${route.id}: road path has unknown stops or bad points`);
      continue;
    }
    const stopsOnPath = path.filter((e) => typeof e === 'string');
    const diagramStops = route.path.filter((e) => typeof e === 'string');
    if (stopsOnPath.join() !== diagramStops.join()) problems.push(`${route.id}: road path visits stops in a different order from the diagram`);

    // Leg lengths against timetable minutes.
    const ring = route.loop ? path.concat([path[0]]) : path;
    const cum = [0];
    for (let i = 1; i < ring.length; i++) cum.push(cum[i - 1] + metres(point(ring[i - 1]), point(ring[i])));
    const at = new Map();
    ring.forEach((e, i) => { if (typeof e === 'string' && !at.has(e)) at.set(e, cum[i]); });
    const order = route.stops.map(([id]) => id);
    for (let k = 1; k < order.length; k++) {
      const minutes = route.stops[k][1] - route.stops[k - 1][1];
      const d = Math.abs(at.get(order[k]) - at.get(order[k - 1]));
      const kmh = (d / 1000) / (minutes / 60);
      if (minutes > 0 && (kmh < SPEED.min || kmh > SPEED.max)) {
        problems.push(`${route.id}: ${order[k - 1]} → ${order[k]} is ${Math.round(d)} m in ${minutes} min (${kmh.toFixed(1)} km/h)`);
      }
    }
  }
  return problems;
}

// Merges geo.json into the network shape used by the seed.
export function withGeo(network, geo) {
  return {
    ...network,
    stops: network.stops.map((s) => (geo.stops[s.id] ? { ...s, lng: geo.stops[s.id][0], lat: geo.stops[s.id][1] } : s)),
    routes: network.routes.map((r) => (geo.routes[r.id] ? { ...r, geoPath: geo.routes[r.id] } : r)),
  };
}
