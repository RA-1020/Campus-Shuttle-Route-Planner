// Loads the network from MongoDB in the planner's JSON shape and keeps the shared
// planner (used by the simulator, schedule and seat model) in step with it.
import { Route, ServiceDay, Settings, Stop } from '../models/Network.js';
import { Alert } from '../models/Alert.js';
import { setNetwork } from '../../../shared/planner.js';

export function routeToJson(r) {
  return {
    id: r._id, name: r.name, color: r.color, loop: r.loop,
    ...(r.loop && { lapMinutes: r.lapMinutes }),
    shuttles: r.shuttles, peakShuttles: r.peakShuttles, seats: r.seats,
    stops: r.stops.map((s) => [s.stop, s.minutes]),
    path: r.path.map((p) => (p.stop ? p.stop : [p.x, p.y])),
    ...(r.geoPath?.length && { geoPath: r.geoPath.map((p) => (p.stop ? p.stop : [p.lng, p.lat])) }),
  };
}

export async function loadNetworkJson() {
  const [settings, stops, routes, days] = await Promise.all([
    Settings.findById('planner').lean(),
    Stop.find().lean(),
    Route.find().sort('sortOrder'),
    ServiceDay.find().lean(),
  ]);
  const { _id, ...plannerSettings } = settings || {};
  const service = Object.fromEntries(days.map((d) => [d._id, {
    label: d.label, first: d.first, last: d.last,
    peaks: d.windows.filter((w) => w.kind === 'peak').map((w) => [w.starts, w.ends, w.flow]),
    pause: d.windows.filter((w) => w.kind === 'pause').map((w) => [w.starts, w.ends]),
  }]));
  return {
    settings: plannerSettings,
    stops: stops.map(({ _id: id, custom: _c, ...rest }) => ({ id, ...rest })),
    routes: routes.map(routeToJson),
    service,
  };
}

let version = 0;
let current = null;
export const networkVersion = () => version;
export const currentNetwork = () => current;

// Re-reads the network and applies active, published closures.
export async function refreshNetwork() {
  const now = new Date();
  const [data, closures] = await Promise.all([
    loadNetworkJson(),
    Alert.find({ review: 'published', severity: 'closure', startsAt: { $lte: now }, $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }).lean(),
  ]);
  if (!data.routes.length) return null;
  setNetwork(data, { closedRoutes: closures.flatMap((a) => a.routes), closedStops: closures.flatMap((a) => a.stops) });
  current = data;
  version += 1;
  return data;
}
