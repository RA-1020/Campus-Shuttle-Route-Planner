// The campus clock, the duty schedule and the bench layout. No database needed.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setNetwork, toMinutes } from '../../shared/planner.js';
import { benchesFor } from '../src/lib/benches.js';
import { campusTime, zonedDate } from '../src/live/clock.js';
import { dutySchedule } from '../src/live/schedule.js';

const network = JSON.parse(fs.readFileSync(new URL('../seed/network.json', import.meta.url), 'utf8'));
before(() => setNetwork(network));

describe('Campus clock (Asia/Karachi, UTC+5)', () => {
  it('reads campus time whatever the server time zone is', () => {
    const t = campusTime(new Date('2026-12-28T04:30:00Z'), { demo: false });
    assert.deepEqual(t, { dayKey: 'weekday', minutes: toMinutes('09:30'), date: '2026-12-28', demo: false });
  });

  it('knows Fridays and weekends, also when it is still the day before in UTC', () => {
    assert.equal(campusTime(new Date('2026-12-25T06:00:00Z'), { demo: false }).dayKey, 'friday');
    assert.equal(campusTime(new Date('2026-12-25T20:00:00Z'), { demo: false }).dayKey, 'weekend');
  });

  it('replays a weekday outside service hours only when the demo clock is on', () => {
    const night = new Date('2026-12-26T21:00:00Z');
    assert.equal(campusTime(night, { demo: false }).demo, false);
    const demo = campusTime(night, { demo: true });
    assert.equal(demo.demo, true);
    assert.ok(demo.minutes >= toMinutes('07:25') && demo.minutes <= toMinutes('17:30'));
  });

  it('turns a campus date and time back into the real moment', () => {
    assert.equal(zonedDate('2026-12-28', toMinutes('09:30')).toISOString(), '2026-12-28T04:30:00.000Z');
  });
});

describe('Duty schedule', () => {
  const fleet = Object.fromEntries(network.routes.map((r) => [r.id, Array.from({ length: r.peakShuttles }, (_, i) => `${r.id}-${i + 1}`)]));

  it('gives every run one shuttle from its own route', () => {
    const runs = dutySchedule('weekday', fleet);
    assert.ok(runs.length > 0);
    assert.equal(new Set(runs.map((r) => r.id)).size, runs.length, 'run ids are unique');
    for (const run of runs) assert.ok(fleet[run.route].includes(run.vehicle), run.id);
  });

  it('starts no runs during the Friday prayer break or at the weekend', () => {
    const inBreak = dutySchedule('friday', fleet).filter((r) => r.dep >= toMinutes('13:00') && r.dep < toMinutes('14:00'));
    assert.deepEqual(inBreak, []);
    assert.deepEqual(dutySchedule('weekend', fleet), []);
  });
});

describe('Bench layout', () => {
  it('adds up to the seats of the shuttle, at most four to a bench', () => {
    for (let seats = 1; seats <= 60; seats++) {
      const benches = benchesFor(seats);
      assert.equal(benches.reduce((sum, b) => sum + b.zones, 0), seats);
      assert.ok(benches.every((b) => b.zones >= 1 && b.zones <= 4));
      assert.equal(new Set(benches.map((b) => b.label)).size, benches.length, 'bench names are unique');
    }
  });
});
