// From a planned trip to its shuttle: the link, the story while it happens, and the screens that offer it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import network from '../../server/seed/network.json';
import geo from '../../server/seed/geo.json';
import LivePage from '../src/pages/LivePage.jsx';
import DeparturesPage from '../src/pages/DeparturesPage.jsx';
import { canFollow, journeyLink, readTrip, rideProgress } from '../src/lib/ride.js';
import { planTrip, setNetwork } from '../src/lib/planner.js';
import { fakeServer, renderScreen } from './helpers.jsx';

const withRoads = {
  ...network,
  stops: network.stops.map((s) => ({ ...s, lng: geo.stops[s.id][0], lat: geo.stops[s.id][1] })),
  routes: network.routes.map((r) => ({ ...r, geoPath: geo.routes[r.id] })),
};
const plan = (from, to) => planTrip({ from, to, day: 'weekday', dayCode: 'wed', mode: 'depart', time: 600, early: 0, transfer: true }).journeys[0];
const tripOf = (journey) => readTrip(new URLSearchParams(journeyLink(journey).split('?')[1]).get('trip'));
const at = (leg, stopIndex, moving = false, more = {}) => ({ run: leg.run, runDep: leg.departure, route: leg.route.id, stopIndex, moving, progress: 0.5, ...more });

describe('following a planned trip', () => {
  beforeEach(() => setNetwork(withRoads));

  it('keeps every ride of a journey through the link', () => {
    for (const [from, to] of [['seecs', 'scme'], ['hajveri', 'seecs'], ['gate1', 'lib'], ['adm', 'nbs']]) {
      const journey = plan(from, to);
      const legs = tripOf(journey);
      expect(legs.map((l) => [l.from, l.to, l.board, l.arrive])).toEqual(journey.legs.map((l) => [l.from, l.to, l.board, l.arrive]));
    }
  });

  it('refuses a link that no longer matches the timetable', () => {
    expect(readTrip('nowhere.0.600.seecs.lib')).toBeNull();
    expect(readTrip('ring.0.600.moon.lib')).toBeNull();
    expect(readTrip('rubbish')).toBeNull();
  });

  it('tells the story in order', () => {
    const leg = readTrip('ring.0.600.seecs.adm')[0];
    expect(leg.fromIndex).toBeGreaterThan(0);
    const clock = { minutes: leg.board - 3 };
    expect(rideProgress(leg, undefined, clock)).toMatchObject({ phase: 'waiting', minutes: 3 });
    expect(rideProgress(leg, { ...at(leg, 4), run: 'other', runDep: leg.departure - 30 }, clock).phase).toBe('waiting');
    expect(rideProgress(leg, at(leg, leg.fromIndex - 1, true), clock)).toMatchObject({ phase: 'approaching', stops: 1 });
    expect(rideProgress(leg, at(leg, leg.fromIndex), clock).phase).toBe('here');
    expect(rideProgress(leg, at(leg, leg.toIndex - 1, true), clock)).toMatchObject({ phase: 'riding', stops: 1 });
    expect(rideProgress(leg, at(leg, leg.toIndex), clock).phase).toBe('arrived');
  });

  it('carries on past the end of a loop when the shuttle starts its next lap', () => {
    const ring = tripOf({ legs: [{ route: { id: 'ring' }, direction: { heading: 'clockwise' }, departure: 600, from: 'seecs', to: 'conc3' }] })[0];
    const lap = ring.route.stops.length;
    expect(ring.toIndex).toBeGreaterThan(lap);
    const next = { run: `ring.0.${600 + ring.route.lapMinutes}`, runDep: 600 + ring.route.lapMinutes, route: 'ring', stopIndex: 0, moving: false };
    expect(rideProgress(ring, next, { minutes: 630 })).toMatchObject({ phase: 'riding', stops: ring.toIndex - lap });
  });

  it('can only be followed today and within the hour', () => {
    const clock = { minutes: 600, dayKey: 'weekday', demo: true };
    expect(canFollow({ board: 630 }, 'wed', clock)).toBe(true);
    expect(canFollow({ board: 700 }, 'wed', clock)).toBe(false);
    expect(canFollow({ board: 590 }, 'wed', clock)).toBe(false);
    expect(canFollow({ board: 630 }, 'fri', clock)).toBe(false);
    expect(canFollow({ board: 630 }, 'wed', undefined)).toBe(false);
  });
});

describe('screens', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the trip and its shuttle on the Live page', async () => {
    fakeServer({
      'GET /api/network': [200, network],
      'GET /api/live/runs/ring.0.600': [200, {
        clock: { minutes: 590, dayKey: 'weekday', demo: true },
        run: { id: 'ring.0.600', vehicle: 'RR-1', route: 'ring', dir: 0, departs: 600, status: { state: 'ok' }, cancelled: false }, arrival: null,
      }],
    });
    renderScreen(<LivePage />, { at: '/live?trip=ring.0.600.seecs.adm' });
    await waitFor(() => expect(screen.getByLabelText('Your trip').textContent).toContain('RR-1'));
  });

  it('offers to follow a departure', async () => {
    fakeServer({ 'GET /api/live/stops/seecs': [200, { clock: { minutes: 600 }, arrivals: [{
      run: 'ring.0.600', vehicle: 'RR-1', route: 'ring', dir: 0, heading: 'clockwise', short: 'Clockwise loop', scheduled: 604, eta: 4, delay: 0,
      live: true, stale: false, onboard: 3, seats: 10, expectedFree: 6, chance: 0.9, status: { state: 'ok' }, cancelled: false,
    }] }] });
    renderScreen(<DeparturesPage />, { at: '/departures?stop=seecs' });
    const link = await screen.findByRole('link', { name: 'Follow RR-1 live' });
    expect(link.getAttribute('href')).toBe('/live?trip=ring.0.600.seecs');
  });
});
