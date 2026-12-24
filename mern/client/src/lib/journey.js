// Words for planner results, ported from Assignment 2, plus live alerts and reports.
import { crowding, formatTime, getService, getStop, getRoutes, toMinutes } from './planner.js';

export const stopName = (id) => getStop(id)?.name || id;

export function journeyCrowding(journey, day) {
  const levels = journey.legs.map((leg) => crowding(leg, day));
  if (levels.includes('full')) return 'full';
  if (levels.includes('busy')) return 'busy';
  return '';
}

function seatText(result) {
  const day = result.query.day;
  const best = result.journeys[0];
  if (journeyCrowding(best, day) !== 'full') return '';
  const seats = best.legs[0].route.seats;
  const calmer = result.journeys.slice(1).find((j) => journeyCrowding(j, day) !== 'full');
  if (calmer) return ` Often full (${seats} seats). The ${formatTime(calmer.board)} is safer.`;
  return ` Often full (${seats} seats), so be early.`;
}

export function summaryFor(result) {
  const q = result.query;
  const best = result.journeys[0];
  if (result.status === 'ok' && q.mode === 'arrive') {
    const spare = q.time - best.arrive;
    return {
      heading: `Catch the ${formatTime(best.board)} shuttle.`,
      text: `Arrives ${formatTime(best.arrive)}${spare === 0 ? ', right on time.' : `, ${spare} min to spare.`}${seatText(result)}`,
    };
  }
  if (result.status === 'ok') {
    return {
      heading: `Next shuttle: ${formatTime(best.board)}.`,
      text: `Arrives at ${stopName(q.to)} at ${formatTime(best.arrive)}.${seatText(result)}`,
    };
  }
  if (result.status === 'late') {
    const lateBy = result.late.arrive - q.time;
    return {
      heading: `No shuttle gets you there by ${formatTime(q.time)}.`,
      text: lateBy <= 0
        ? `The closest arrives ${formatTime(result.late.arrive)}, inside your ${q.early} min buffer.`
        : `The earliest arrives ${formatTime(result.late.arrive)}, ${lateBy} min late.`,
    };
  }
  if (result.status === 'none') {
    return { heading: `No shuttles after ${formatTime(q.time)}.`, text: `The last shuttles leave at ${formatTime(toMinutes(getService()[q.day].last))}.` };
  }
  if (result.status === 'no-route') {
    return {
      heading: `No shuttle connects these stops${q.transfer ? '' : ' directly'}.`,
      text: q.transfer ? 'It would take more than two changes, or a closure has cut the route. Walking is your best bet.' : 'Turn on Allow changes under Options.',
    };
  }
  return { heading: 'No shuttles that day.', text: 'Shuttles run Monday to Friday.' };
}

export function walkText(result) {
  const { query: q, walk } = result;
  const best = result.journeys[0];
  if (best && walk <= best.duration) return `Walking takes about ${walk} min, quicker than the shuttle.`;
  if (result.status !== 'ok' && q.mode === 'arrive') return `Walking takes about ${walk} min. Leave by ${formatTime(q.time - q.early - walk)}.`;
  return `Walking takes about ${walk} min.`;
}

export function pauseText(query) {
  const service = getService()[query.day];
  if (!service) return '';
  for (const [a, b] of service.pause) {
    const start = toMinutes(a);
    const end = toMinutes(b);
    if (query.time >= start - 30 && query.time <= end + 30) return `Shuttles pause for Jummah, ${formatTime(start)} to ${formatTime(end)}.`;
  }
  return '';
}

export function daysText(days) {
  const order = ['mon', 'tue', 'wed', 'thu', 'fri'];
  const codes = order.filter((c) => days.includes(c));
  const short = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri' };
  if (codes.length === 5) return 'Every weekday';
  if (codes.join() === 'mon,tue,wed,thu') return 'Mon–Thu';
  return codes.map((c) => short[c]).join(', ');
}

// The names of what an alert covers: "Gate 2 Link, Sports Complex".
export function alertScope(alert) {
  const routes = getRoutes();
  return [
    ...alert.routes.map((id) => routes.find((r) => r.id === id)?.name || id),
    ...alert.stops.map((id) => stopName(id)),
  ].join(', ');
}

export const CROWD_LABELS = { seats: 'Seats free', standing: 'Standing room', full: 'Full' };
export const SEVERITY_LABELS = { info: 'Notice', delay: 'Delay', closure: 'Closure' };

// The stops a shuttle has yet to reach on this run, with timetable minutes from where it is now.
export function stopsAhead(v, direction) {
  const { stops, minutes, route } = direction;
  const last = route.loop ? route.stops.length : stops.length - 1; // loops are listed twice
  if (v.stopIndex >= last) return [];
  const now = minutes[v.stopIndex] + (minutes[v.stopIndex + 1] - minutes[v.stopIndex]) * (v.progress || 0);
  return stops.slice(v.stopIndex + 1, last + 1)
    .map((stop, i) => ({ stop, index: v.stopIndex + 1 + i, minutes: Math.round(minutes[v.stopIndex + 1 + i] - now) }));
}
