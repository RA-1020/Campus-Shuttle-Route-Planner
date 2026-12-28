// The shuttle to catch next for a saved trip.
import { WEEK, dayCodeFor, formatTime, planTrip, serviceKeyFor, toMinutes } from './planner.js';
import { journeyCrowding } from './journey.js';

// The trip's days in the order they come up, starting with today. Today comes round again
// at the end, for a trip taken once a week whose shuttle has already left.
export function comingDays(days, now) {
  const today = dayCodeFor(now);
  const start = today ? WEEK.findIndex((d) => d.code === today) : 0;
  const list = [];
  for (let i = 0; i <= (today ? 5 : 4); i++) {
    const day = WEEK[(start + i) % 5];
    if (!days.includes(day.code)) continue;
    let when = day.short;
    if (today && i === 0) when = 'Today';
    else if (today && i === 1 && start + 1 < 5) when = 'Tomorrow';
    list.push({ code: day.code, when });
  }
  return list;
}

export function nextShuttle(trip, now = new Date()) {
  const minutes = now.getHours() * 60 + now.getMinutes();
  const wanted = toMinutes(trip.time);
  for (const next of comingDays(trip.days, now)) {
    const isToday = next.when === 'Today';
    const day = serviceKeyFor(next.code);
    const result = planTrip({
      from: trip.from, to: trip.to, day, mode: trip.mode,
      time: isToday && trip.mode === 'depart' ? Math.max(wanted, minutes) : wanted,
      early: trip.mode === 'arrive' ? trip.early : 0, transfer: trip.allowChanges,
    });
    const best = result.journeys.find((j) => !isToday || j.board >= minutes);
    if (best) {
      const crowd = journeyCrowding(best, day);
      return { ...next, best, time: formatTime(best.board), note: `arrives ${formatTime(best.arrive)}`, routes: best.legs.map((l) => l.route), tag: crowd === 'full' ? 'Likely full' : crowd === 'busy' ? 'Busy' : '' };
    }
    // Today's shuttles have left: look at the trip's next day.
    if (isToday && (result.status === 'ok' || wanted < minutes)) continue;
    return { ...next, time: 'Walk', note: `about ${result.walk} min`, routes: [], tag: '' };
  }
  return null;
}
