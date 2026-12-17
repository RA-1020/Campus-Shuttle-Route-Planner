// Pretends to be the sensor boxes on every shuttle and sends their readings to
// POST /api/telemetry over HTTP, signed with each shuttle's device key, exactly as
// real hardware would. Run the server with SIMULATOR=off, then:
//   npm run devices                 (uses server/.device-keys.json from npm run seed)
//   API_URL=https://… npm run devices
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setNetwork } from '../../shared/planner.js';
import { campusTime } from '../src/live/clock.js';
import { dutySchedule, runMinutes } from '../src/live/schedule.js';
import { DWELL, runStateAt, simulateRun } from '../src/live/sim.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const api = (process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '');
const keysFile = path.join(here, '..', '.device-keys.json');
if (!fs.existsSync(keysFile)) {
  console.error('No device keys. Run `npm run seed` first, or issue keys from the dashboard into server/.device-keys.json.');
  process.exit(1);
}
const devices = JSON.parse(fs.readFileSync(keysFile, 'utf8'));
const byRoute = {};
for (const [id, d] of Object.entries(devices)) (byRoute[d.route] ||= []).push(id);

setNetwork(await (await fetch(`${api}/api/network`)).json());
console.log(`Sending readings for ${Object.keys(devices).length} shuttles to ${api} every 5 seconds. Ctrl+C to stop.`);

const sims = new Map();
const last = new Map();

async function tick() {
  const t = campusTime(new Date());
  if (t.dayKey === 'weekend') return;
  const active = new Map();
  for (const run of dutySchedule(t.dayKey, byRoute)) {
    const seats = devices[run.vehicle].seats;
    const key = `${t.date}:${run.id}`;
    if (t.minutes < run.dep - 1 || t.minutes > run.dep + run.duration + 12) continue;
    if (!sims.has(key)) sims.set(key, simulateRun(run, t.date, t.dayKey, seats));
    const state = runStateAt(run, sims.get(key), t.minutes, seats);
    if (!state) continue;
    const prev = active.get(run.vehicle);
    if (!prev || run.dep < prev.run.dep) active.set(run.vehicle, { run, state, key });
  }
  let sent = 0;
  await Promise.all([...active.values()].map(async ({ run, state, key }) => {
    const before = last.get(key);
    last.set(key, state.offset);
    const mins = runMinutes(run.dir);
    const j = before === undefined ? -1 : mins.findIndex((m) => m + DWELL > before && m + DWELL <= state.offset);
    const stop = j === -1 ? null : sims.get(key).stops[j];
    const body = {
      vehicle: run.vehicle, route: run.route, dir: run.dirIndex, stopIndex: state.stopIndex,
      progress: Math.round(state.progress * 1000) / 1000, moving: state.moving, zones: state.zones,
      ...(stop && { event: { stopIndex: stop.stopIndex, arrived: stop.arrived, alighted: stop.alighted, boarded: stop.boarded, departed: stop.departed } }),
    };
    const res = await fetch(`${api}/api/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Device ${devices[run.vehicle].key}` },
      body: JSON.stringify(body),
    });
    if (res.ok) sent += 1;
    else console.warn(run.vehicle, res.status, (await res.json().catch(() => ({}))).error);
  }));
  console.log(`${new Date().toLocaleTimeString()}  ${sent} readings${t.demo ? ' (demo clock)' : ''}`);
}

await tick();
setInterval(() => tick().catch((e) => console.error(e.message)), 5000);
