// The live map: a shuttle keeps the same road line between readings, and the ride sheet's stops ahead.
import { describe, expect, it } from 'vitest';
import network from '../../server/seed/network.json';
import geo from '../../server/seed/geo.json';
import { runLine } from '../src/lib/geo.js';
import { stopsAhead } from '../src/lib/journey.js';
import { buildDirections, setNetwork } from '../src/lib/planner.js';

setNetwork({
  ...network,
  stops: network.stops.map((s) => ({ ...s, lng: geo.stops[s.id][0], lat: geo.stops[s.id][1] })),
  routes: network.routes.map((r) => ({ ...r, geoPath: geo.routes[r.id] })),
});

describe('live map', () => {
  it('gives the same line for the same run, so shuttles glide instead of jumping', () => {
    const [first, second] = [buildDirections(), buildDirections()];
    first.forEach((d, i) => expect(runLine(second[i], d.route.stops.length)).toBe(runLine(d, d.route.stops.length)));
    expect(runLine(first[0], 5)).not.toBe(runLine(first[1], 5));
  });

  it('lists the stops left on a one-way run, soonest first', () => {
    const lake = buildDirections().find((d) => d.route.id === 'lake');
    const ahead = stopsAhead({ stopIndex: 1, progress: 0.5 }, lake);
    expect(ahead.map((s) => s.stop)).toEqual(lake.stops.slice(2));
    expect(ahead.every((s, i) => i === 0 || s.minutes >= ahead[i - 1].minutes)).toBe(true);
    expect(stopsAhead({ stopIndex: lake.stops.length - 1, progress: 0 }, lake)).toEqual([]);
  });

  it('ends a loop back at its first stop', () => {
    const ring = buildDirections().find((d) => d.route.loop);
    expect(stopsAhead({ stopIndex: 0, progress: 0 }, ring).at(-1).stop).toBe(ring.stops[0]);
  });
});
