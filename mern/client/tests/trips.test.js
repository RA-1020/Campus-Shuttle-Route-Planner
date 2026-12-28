// Which shuttle a saved trip points to, at different times of the week.
import { beforeAll, describe, expect, it } from 'vitest';
import network from '../../server/seed/network.json';
import { setNetwork, toMinutes } from '../src/lib/planner.js';
import { nextShuttle } from '../src/lib/trips.js';

const trip = { from: 'adm', to: 'nbs', days: ['mon', 'wed'], mode: 'arrive', time: '10:00', early: 5, allowChanges: true };
const monday = (time) => new Date(`2026-12-28T${time}:00`);

describe('next shuttle for a saved trip', () => {
  beforeAll(() => setNetwork(network));

  it("is today's before it leaves", () => {
    const next = nextShuttle(trip, monday('08:00'));
    expect(next.when).toBe('Today');
    expect(next.best.arrive).toBeLessThanOrEqual(toMinutes('09:55'));
  });

  it("moves to the trip's next day once today's has left", () => {
    expect(nextShuttle(trip, monday('12:00'))).toMatchObject({ code: 'wed', when: 'Wed' });
    expect(nextShuttle({ ...trip, days: ['mon', 'tue'] }, monday('12:00')).when).toBe('Tomorrow');
  });

  it('comes round to next week for a trip taken once a week', () => {
    expect(nextShuttle({ ...trip, days: ['mon'] }, monday('12:00'))).toMatchObject({ code: 'mon', when: 'Mon' });
  });

  it('offers later shuttles today for a "leave after" trip', () => {
    const next = nextShuttle({ ...trip, mode: 'depart' }, monday('12:00'));
    expect(next.when).toBe('Today');
    expect(next.best.board).toBeGreaterThanOrEqual(toMinutes('12:00'));
  });

  it('starts from Monday at the weekend', () => {
    expect(nextShuttle(trip, new Date('2026-12-27T12:00:00'))).toMatchObject({ code: 'mon', when: 'Mon' });
  });
});
