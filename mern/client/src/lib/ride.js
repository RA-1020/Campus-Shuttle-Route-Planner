// Following a planned trip on the live map. A trip in the address is its rides joined by "_", each
// "route.direction.departure.from.to": the timetable run, where you get on and where you get off.
import { buildDirections, dayCodeFor, serviceKeyFor } from './planner.js';

export const FOLLOW_AHEAD = 60; // minutes before boarding that a trip can be followed

const directionsOf = (routeId) => buildDirections().filter((d) => d.route.id === routeId);

export function runOf(leg) {
  const dir = directionsOf(leg.route.id).findIndex((d) => d.heading === leg.direction.heading);
  return `${leg.route.id}.${dir}.${leg.departure}`;
}

export const tripLink = (rides) => `/live?trip=${rides.map((r) => [r.run, r.from, r.to].filter(Boolean).join('.')).join('_')}`;
export const journeyLink = (journey) => tripLink(journey.legs.map((leg) => ({ run: runOf(leg), from: leg.from, to: leg.to })));

// Back to legs the maps can draw, or null if the timetable has changed since the link was made.
export function readTrip(text) {
  if (!text) return null;
  const legs = text.split('_').map((part) => {
    const [routeId, dir, dep, from, to] = part.split('.');
    const direction = directionsOf(routeId)[Number(dir)];
    const departure = Number(dep);
    if (!direction || !Number.isInteger(departure)) return null;
    const fromIndex = direction.stops.indexOf(from);
    const toIndex = to ? direction.stops.indexOf(to, fromIndex + 1) : -1;
    if (fromIndex === -1 || (to && toIndex === -1)) return null;
    return {
      run: `${routeId}.${dir}.${departure}`, route: direction.route, direction, departure, from, to: to || null, fromIndex, toIndex,
      board: departure + direction.minutes[fromIndex], arrive: to ? departure + direction.minutes[toIndex] : null,
    };
  });
  return legs.every(Boolean) ? legs : null;
}

// Whether a journey planned for `dayCode` leaves soon enough to follow, by the live system's clock.
export function canFollow(journey, dayCode, clock) {
  if (!clock) return false;
  const sameDay = clock.demo ? serviceKeyFor(dayCode) === clock.dayKey : dayCodeFor(new Date()) === dayCode;
  const wait = journey.board - clock.minutes;
  return sameDay && wait >= -1 && wait <= FOLLOW_AHEAD;
}

// Where one ride of a trip has got to:
//   waiting      the shuttle has not started this run (it may be finishing another one)
//   approaching  on its way to your stop     here    standing at your stop
//   riding       past your stop, on the way  arrived at the stop where you get off (or gone past it)
// with the stops and minutes left to your stop, or to where you get off.
export function rideProgress(leg, v, clock) {
  const { minutes, stops, route } = leg.direction;
  const now = clock?.minutes ?? leg.board;
  const lap = route.loop ? route.stops.length : stops.length - 1;
  let at = null; // position in the direction's stops
  if (v?.run === leg.run) at = v.stopIndex;
  // A ride can go past a loop's first stop: the same shuttle then carries on as its next run.
  else if (v?.run && route.loop && leg.toIndex > lap && v.route === route.id && v.runDep > leg.departure && v.runDep <= leg.arrive + 5
    && v.run.startsWith(leg.run.slice(0, leg.run.lastIndexOf('.') + 1))) at = v.stopIndex + lap;

  if (at === null) {
    // Without a position, go by which run the shuttle is on, then by the clock.
    const before = v?.runDep != null ? v.runDep < leg.departure : now < leg.board;
    if (before) return { phase: 'waiting', stops: null, minutes: Math.max(0, leg.board - now) };
    if (leg.to && now < leg.arrive) return { phase: 'riding', stops: null, minutes: leg.arrive - now };
    return { phase: 'arrived', stops: 0, minutes: 0 };
  }
  const here = minutes[at] + (minutes[Math.min(at + 1, minutes.length - 1)] - minutes[at]) * (v.moving ? v.progress || 0 : 0);
  const left = (index) => ({ stops: index - at, minutes: Math.max(0, Math.round(minutes[index] - here)) });
  if (at < leg.fromIndex) return { phase: 'approaching', ...left(leg.fromIndex) };
  if (at === leg.fromIndex && !v.moving) return { phase: 'here', stops: 0, minutes: 0 };
  if (!leg.to) return { phase: 'arrived', stops: 0, minutes: 0 };
  if (at < leg.toIndex) return { phase: 'riding', ...left(leg.toIndex) };
  return { phase: 'arrived', stops: 0, minutes: 0 };
}
