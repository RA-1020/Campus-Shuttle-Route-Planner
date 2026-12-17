// Gives a new database a history: replays past service days through the simulator,
// producing the stop events the sensors would have recorded, and trains the seat
// model on them in time order. Each forecast is scored before the model sees the
// answer, so the accuracy it reports is honest.
import { campusTime, zonedDate } from './clock.js';
import { dutySchedule, runMinutes, runStops } from './schedule.js';
import { simulateRun } from './sim.js';
import { learn, resetModel } from './model.js';

function pastServiceDays(count, now) {
  const days = [];
  for (let back = 1; days.length < count && back < 60; back++) {
    const t = campusTime(new Date(now.getTime() - back * 86_400_000), { demo: false });
    if (t.dayKey !== 'weekend') days.unshift(t);
  }
  return days;
}

export function pretrain(fleet, { days = 8, now = new Date() } = {}) {
  resetModel();
  const events = [];
  for (const day of pastServiceDays(days, now)) {
    const runs = dutySchedule(day.dayKey, fleet.byRoute);
    const played = runs.map((run) => {
      const seats = fleet.vehicles.get(run.vehicle).seats;
      return { run, seats, sim: simulateRun(run, day.date, day.dayKey, seats) };
    });
    const stopEvents = played.flatMap(({ run, seats, sim }) => {
      const ids = runStops(run.dir);
      const mins = runMinutes(run.dir);
      return sim.stops.map((s) => ({
        _id: `${run.vehicle}:${day.date}:${run.id}:${s.stopIndex}`,
        vehicle: run.vehicle, route: run.route, dir: run.dirIndex, stopIndex: s.stopIndex, stop: ids[s.stopIndex],
        dayKey: day.dayKey, minutes: Math.round(run.dep + mins[s.stopIndex]), seats,
        arrived: s.arrived, alighted: s.alighted, boarded: s.boarded, departed: s.departed, delay: sim.delay,
        at: zonedDate(day.date, run.dep + mins[s.stopIndex] + sim.delay),
        runId: run.id, runDep: run.dep, ids, mins,
      }));
    }).sort((a, b) => a.at - b.at);

    const history = new Map();
    for (const e of stopEvents) {
      const past = history.get(e.runId) || [];
      learn(e, past);
      const path = e.ids.slice(e.stopIndex + 1, e.stopIndex + 4).map((stop, k) => ({
        stopIndex: e.stopIndex + 1 + k, stop, minutes: e.runDep + e.mins[e.stopIndex + 1 + k],
      }));
      history.set(e.runId, [...past.slice(-4), { stopIndex: e.stopIndex, departed: e.departed, path: path.length === 3 ? path : null }]);
      const { runId, runDep, ids, mins, ...doc } = e;
      events.push(doc);
    }
  }
  return events;
}
