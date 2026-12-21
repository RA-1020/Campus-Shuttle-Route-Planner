// Map geometry: background traced from the campus map, plus helpers that turn
// route paths into SVG points.
import { getStop } from './planner.js';

export const MAP_ROADS = [[[266, 192],[333, 168],[390, 161],[461, 165],[534, 205],[573, 262],[588, 307],[594, 346],[596, 387],[590, 448],[573, 509],[547, 554],[518, 581],[480, 602],[422, 610],[378, 590],[333, 550],[298, 490],[276, 430],[246, 405],[205, 384],[165, 366],[161, 326],[170, 269],[211, 221],[266, 192]],[[6, 16],[90, 19],[138, 54],[266, 192]],[[275, 205],[451, 474]],[[596, 384],[717, 387],[998, 396]],[[570, 259],[621, 230],[704, 227]],[[160, 368],[19, 368]],[[152, 368],[152, 826]],[[45, 558],[152, 558],[243, 547]],[[19, 750],[944, 758]],[[717, 390],[720, 582],[730, 750]],[[573, 512],[621, 582],[998, 582]],[[477, 605],[486, 750]],[[38, 262],[186, 262]],[[707, 384],[704, 288]]];
export const MAP_WATER = [[[221, 494], [250, 502], [269, 544], [275, 582], [307, 621], [333, 640], [358, 672], [390, 698], [435, 717], [467, 736], [467, 750], [422, 746], [371, 730], [342, 710], [323, 678], [294, 662], [256, 660], [211, 654], [193, 627], [205, 605], [243, 605], [280, 621], [275, 602], [261, 570], [243, 531], [218, 507]], [[451, 760], [550, 763], [640, 769], [691, 800], [742, 838], [794, 877], [806, 904], [762, 908], [646, 904], [640, 880], [675, 864], [614, 846], [550, 816], [486, 795], [422, 782], [352, 782], [344, 769], [390, 768]]];
export const MAP_LAKE_LABEL = [621, 813];
// The road from Attar over the lake to SEECS is closed.
export const MAP_CLOSED_ROADS = [{ points: [[160, 503], [243, 535], [288, 525], [298, 490]], label: [318, 532] }];

export const LABEL_OFFSETS = {
  n: { dx: 0, dy: -22, anchor: 'middle' },
  s: { dx: 0, dy: 36, anchor: 'middle' },
  e: { dx: 18, dy: 6, anchor: 'start' },
  w: { dx: -18, dy: 6, anchor: 'end' },
  ne: { dx: 14, dy: -14, anchor: 'start' },
  se: { dx: 14, dy: 30, anchor: 'start' },
  sl: { dx: -10, dy: 34, anchor: 'start' },
  sw: { dx: -14, dy: 34, anchor: 'end' },
};

export const pointsAttr = (points) => points.map((p) => p.join(',')).join(' ');

export function pathPoints(entries) {
  return entries.map((entry) => {
    if (Array.isArray(entry)) return entry;
    const stop = getStop(entry);
    return [stop.x, stop.y];
  });
}

export function routePoints(route) {
  const points = pathPoints(route.path);
  return route.loop ? points.concat([points[0]]) : points;
}

// Drawn points between two neighbouring stops, in travel order.
function segmentBetween(route, fromId, toId) {
  const path = route.path;
  const a = path.indexOf(fromId);
  const b = path.indexOf(toId);
  if (!route.loop) {
    const slice = path.slice(Math.min(a, b), Math.max(a, b) + 1);
    return pathPoints(a <= b ? slice : slice.reverse());
  }
  const walk = (step) => {
    const entries = [path[a]];
    let i = a;
    while (i !== b) {
      i = (i + step + path.length) % path.length;
      if (i !== b && !Array.isArray(path[i])) return null;
      entries.push(path[i]);
    }
    return pathPoints(entries);
  };
  return walk(1) || walk(-1);
}

// Drawn points for the part of a route a rider is on.
export function legPoints(leg) {
  const stops = leg.direction.stops.slice(leg.fromIndex, leg.toIndex + 1);
  let points = [];
  for (let k = 1; k < stops.length; k++) {
    const piece = segmentBetween(leg.route, stops[k - 1], stops[k]) || [];
    points = points.concat(k === 1 ? piece : piece.slice(1));
  }
  return points;
}

// Where a live shuttle is on the map: along the road between its last stop and
// the next, `progress` of the way.
export function vehiclePoint(direction, stopIndex, progress) {
  const last = direction.stops.length - 1;
  const from = Math.min(stopIndex, last - 1);
  const atStop = progress <= 0 || stopIndex >= last;
  if (atStop) {
    const stop = getStop(direction.stops[Math.min(stopIndex, last)]);
    return [stop.x, stop.y];
  }
  const points = legPoints({ route: direction.route, direction, fromIndex: from, toIndex: from + 1 });
  if (points.length < 2) return points[0] || [0, 0];
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let left = lengths.reduce((a, b) => a + b, 0) * Math.min(1, progress);
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]) {
      const t = lengths[i] ? left / lengths[i] : 0;
      return [points[i][0] + (points[i + 1][0] - points[i][0]) * t, points[i][1] + (points[i + 1][1] - points[i][1]) * t];
    }
    left -= lengths[i];
  }
  return points.at(-1);
}
