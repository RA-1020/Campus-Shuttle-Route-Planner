// Campus time. Outside service hours the demo keeps running on a "demo clock" that
// replays a weekday, so the live view always has shuttles to show.
import { config } from '../config.js';
import { getService, toMinutes } from '../../../shared/planner.js';

const parts = (date) => {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: config.timezone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  return Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
};

// { dayKey, minutes (fractional), date: 'YYYY-MM-DD', demo }
export function campusTime(date = new Date(), { demo = config.demoClock } = {}) {
  const p = parts(date);
  const minutes = Number(p.hour) * 60 + Number(p.minute) + Number(p.second) / 60;
  const dayKey = p.weekday === 'Fri' ? 'friday' : ['Sat', 'Sun'].includes(p.weekday) ? 'weekend' : 'weekday';
  const dateKey = `${p.year}-${p.month}-${p.day}`;
  const service = getService()[dayKey];
  const inService = service && minutes >= toMinutes(service.first) - 5 && minutes <= toMinutes(service.last) + 30;
  if (inService || !demo) return { dayKey, minutes, date: dateKey, demo: false };

  const day = getService().weekday;
  const start = toMinutes(day.first) - 5;
  const span = toMinutes(day.last) + 30 - start;
  return { dayKey: 'weekday', minutes: start + (minutes % span), date: `${dateKey}-demo`, demo: true };
}

// Minutes since midnight of `minutes` on the given campus day, as a Date.
export function dateAt(date, minutes) {
  const now = campusTime(date, { demo: false });
  return new Date(date.getTime() + (minutes - now.minutes) * 60_000);
}

// The real moment for `minutes` after midnight on campus date `dateKey` (YYYY-MM-DD).
export function zonedDate(dateKey, minutes) {
  const guess = new Date(`${dateKey}T00:00:00Z`);
  const p = parts(guess);
  const offset = (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess.getTime()) / 60_000;
  return new Date(guess.getTime() + (minutes - offset) * 60_000);
}
