// The trip planner on its own: no server and no database, just the seed network.
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planTrip, setNetwork, toMinutes } from '../../shared/planner.js';

const network = JSON.parse(fs.readFileSync(new URL('../seed/network.json', import.meta.url), 'utf8'));

// A normal Monday to Thursday trip; each test changes only what it needs.
const trip = (changes) => ({ day: 'weekday', mode: 'depart', early: 0, transfer: true, ...changes });

describe('Trip planner', () => {
  // Start every test from the full network, with nothing closed.
  beforeEach(() => setNetwork(network));

  it('finds a direct shuttle when one route serves both stops', () => {
    const result = planTrip(trip({ from: 'adm', to: 'nbs', time: toMinutes('10:00') }));

    assert.equal(result.status, 'ok');
    const best = result.journeys[0];
    assert.equal(best.legs.length, 1);
    assert.equal(best.legs[0].route.id, 'scholars');
    assert.ok(best.board >= toMinutes('10:00'), 'does not leave before the asked time');
    assert.equal(best.duration, 5); // Admin Block is minute 3 on the route, NBS minute 8
  });

  it('says there is no service at the weekend', () => {
    const result = planTrip(trip({ day: 'weekend', from: 'adm', to: 'nbs', time: toMinutes('10:00') }));

    assert.equal(result.status, 'no-service');
    assert.deepEqual(result.journeys, []);
  });

  it('changes shuttles when no single route serves both stops', () => {
    const result = planTrip(trip({ from: 'gate2', to: 'smme', time: toMinutes('10:00') }));

    assert.equal(result.status, 'ok');
    const [first, second] = result.journeys[0].legs;
    assert.equal(first.to, second.from, 'the change happens at one stop');
    assert.ok(second.board >= first.arrive + 2, 'leaves at least 2 minutes to change');
  });

  it('finds no route for that trip when changes are turned off', () => {
    const result = planTrip(trip({ from: 'gate2', to: 'smme', time: toMinutes('10:00'), transfer: false }));

    assert.equal(result.status, 'no-route');
  });

  it('runs no shuttles during the Friday prayer break', () => {
    const result = planTrip(trip({ day: 'friday', from: 'adm', to: 'nbs', time: toMinutes('13:10') }));

    assert.equal(result.status, 'ok');
    // The break ends at 2 pm and Admin Block is 3 minutes into the route.
    assert.ok(result.journeys[0].board >= toMinutes('14:00'));
  });

  it('reports the earliest option as late when nothing can arrive in time', () => {
    const result = planTrip(trip({ mode: 'arrive', from: 'adm', to: 'nbs', time: toMinutes('07:00') }));

    assert.equal(result.status, 'late'); // service only starts at 7:30
    assert.ok(result.late.arrive > toMinutes('07:00'));
  });

  it('plans around a closed route', () => {
    const query = trip({ from: 'adm', to: 'conc3', time: toMinutes('10:00') });
    setNetwork(network, { closedRoutes: ['scholars'] });
    const result = planTrip(query);

    assert.equal(result.status, 'ok');
    const used = result.journeys.flatMap((j) => j.legs.map((leg) => leg.route.id));
    assert.ok(!used.includes('scholars'));
  });

  it('cannot reach a closed stop', () => {
    setNetwork(network, { closedStops: ['nbs'] });
    const result = planTrip(trip({ from: 'adm', to: 'nbs', time: toMinutes('10:00') }));

    assert.equal(result.status, 'no-route');
  });
});
