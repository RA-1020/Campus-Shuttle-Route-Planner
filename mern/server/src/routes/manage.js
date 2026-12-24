// Stop and route administration. Admins add, edit and delete them here; the
// planner, timetables and live system pick the changes up straight away.
// Anything changed here is marked `custom`, so seed updates leave it alone.
import { Router } from 'express';
import { z } from 'zod';
import { Route, Stop } from '../models/Network.js';
import { Alert } from '../models/Alert.js';
import { Trip } from '../models/Trip.js';
import { Vehicle } from '../models/Vehicle.js';
import { StopEvent } from '../models/StopEvent.js';
import { STOP_KINDS } from '../models/enums.js';
import { asyncRoute, conflict, invalid, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { benchesFor } from '../lib/benches.js';
import { estimatePosition, nearestRoad, roadPath } from '../lib/roads.js';
import { requireRole } from '../middleware/auth.js';
import { refreshNetwork, routeToJson } from '../live/network.js';
import { loadFleet, resetRoute } from '../live/hub.js';
import { forgetRouteStats } from '../live/model.js';
import { forgetKeys } from './telemetry.js';

const router = Router();
const admin = requireRole('admin');

const number = (min, max) => z.number({ error: 'Enter a number.' }).min(min, `At least ${min}.`).max(max, `At most ${max}.`);
const whole = (min, max) => number(min, max).int('Use a whole number.');
const name = (max) => z.string({ error: 'Enter a name.' }).trim().min(1, 'Enter a name.').max(max, `Keep the name to ${max} characters.`);

const stopSchema = z.object({
  name: name(60),
  kind: z.enum(STOP_KINDS, { error: 'Choose hostel, academic, facility or gate.' }),
  x: number(0, 1000),
  y: number(0, 820),
  lng: number(-180, 180).optional(),
  lat: number(-90, 90).optional(),
}).strict().refine((s) => (s.lng === undefined) === (s.lat === undefined), { message: 'Give both longitude and latitude, or neither.', path: ['lng'] });

const routeSchema = z.object({
  name: name(40),
  color: z.string({ error: 'Choose a colour.' }).regex(/^#[0-9a-f]{6}$/i, 'Use a colour such as #1a7f5a.'),
  loop: z.boolean({ error: 'loop must be true or false.' }),
  lapMinutes: whole(1, 180).optional(),
  shuttles: whole(1, 30),
  peakShuttles: whole(1, 40),
  seats: whole(1, 60),
  stops: z.array(z.object({ stop: z.string().min(1, 'Choose a stop.'), minutes: whole(0, 180) }), { error: 'Add the stops.' })
    .min(2, 'A route needs at least two stops.').max(40, 'At most 40 stops.'),
}).strict();

// "Gate 3 Link" -> "gate-3-link", with a number added if that id is taken.
async function newId(Model, text) {
  const base = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!base) throw invalid({ name: 'Use some letters or numbers in the name.' });
  let id = base;
  for (let n = 2; await Model.exists({ _id: id }); n++) id = `${base}-${n}`;
  return id;
}

// Shuttles only stop on roads, so a stop's map position is moved to the nearest one. Without a
// position it is estimated from the diagram, so the street map stays complete.
const NEAR_ROAD = 250; // metres
async function placeOnRoad({ x, y, lng, lat }) {
  let point = [lng, lat];
  if (lng === undefined) {
    const known = await Stop.find({ lng: { $ne: null }, lat: { $ne: null } }).lean();
    point = estimatePosition(x, y, known);
    if (!point) return {};
  }
  const road = nearestRoad(point);
  if (lng !== undefined && road.away > NEAR_ROAD) throw invalid({ lng: 'That point is not near a campus road. Check the two numbers.' });
  return { lng: road.at[0], lat: road.at[1] };
}

router.post('/stops', admin, asyncRoute(async (req, res) => {
  const data = parse(stopSchema, req.body);
  const position = await placeOnRoad(data);
  const stop = await Stop.create({ _id: await newId(Stop, data.name), ...data, ...position, label: 's', custom: true });
  await refreshNetwork();
  res.status(201).location(`/api/stops/${stop.id}`).json({ stop: { id: stop.id, ...data, ...position } });
}));

router.put('/stops/:id', admin, asyncRoute(async (req, res) => {
  const data = parse(stopSchema, req.body);
  const stop = await Stop.findById(req.params.id);
  if (!stop) throw notFound('That stop does not exist.');
  // Left empty or untouched, the position on the street map stays exactly where it was.
  const moved = data.lng !== undefined && (data.lng !== stop.lng || data.lat !== stop.lat);
  const position = moved || stop.lng == null ? await placeOnRoad(data) : { lng: stop.lng, lat: stop.lat };
  // A renamed stop drops its short map name, so the new name shows.
  if (stop.name !== data.name) {
    stop.mapName = undefined;
    stop.extraLabel = undefined;
  }
  stop.set({ ...data, ...position, custom: true });
  await stop.save();
  if (moved) {
    for (const route of await Route.find({ 'stops.stop': stop._id })) {
      route.set({ geoPath: await streetPath(route.stops.map((s) => s.stop), route.loop), custom: true });
      await route.save();
    }
  }
  await refreshNetwork();
  res.json({ stop: { id: stop.id, ...data, ...position } });
}));

// A stop in use cannot be deleted: riders' trips and current alerts depend on it.
router.delete('/stops/:id', admin, asyncRoute(async (req, res) => {
  const { id } = req.params;
  const stop = await Stop.findById(id);
  if (!stop) throw notFound('That stop does not exist.');
  const routes = await Route.find({ 'stops.stop': id });
  if (routes.length) throw conflict(`Take it off these routes first: ${routes.map((r) => r.name).join(', ')}.`);
  const trips = await Trip.countDocuments({ $or: [{ from: id }, { to: id }] });
  if (trips) throw conflict(`${trips} saved ${trips === 1 ? 'trip uses' : 'trips use'} this stop.`);
  if (await Alert.exists({ stops: id, $or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }] })) {
    throw conflict('A current or upcoming alert names this stop. Edit or delete the alert first.');
  }
  await stop.deleteOne();
  await refreshNetwork();
  res.status(204).end();
}));

async function checkRoute(data) {
  const fields = {};
  const ids = data.stops.map((s) => s.stop);
  if (new Set(ids).size !== ids.length) fields.stops = 'List each stop only once.';
  else if ((await Stop.countDocuments({ _id: { $in: ids } })) !== ids.length) fields.stops = 'One of those stops does not exist.';
  else if (data.stops[0].minutes !== 0) fields.stops = 'The first stop is at minute 0.';
  else if (data.stops.some((s, i) => i && s.minutes <= data.stops[i - 1].minutes)) fields.stops = 'Minutes must go up at every stop.';
  if (data.loop && !(data.lapMinutes > data.stops.at(-1).minutes)) fields.lapMinutes = 'A lap must take longer than the time to the last stop.';
  if (data.peakShuttles < data.shuttles) fields.peakShuttles = 'Peak shuttles must be at least the normal number.';
  if (Object.keys(fields).length) throw invalid(fields);
}

// On the street map a route follows the campus roads between its stops.
async function streetPath(ids, loop) {
  const stops = await Stop.find({ _id: { $in: ids }, lng: { $ne: null }, lat: { $ne: null } }).lean();
  if (stops.length !== ids.length) return [];
  return roadPath(ids, new Map(stops.map((s) => [s._id, [s.lng, s.lat]])), loop);
}

// On the diagram, new or re-ordered stops are joined by straight lines.
const routePaths = async (ids, loop) => ({ path: ids.map((stop) => ({ stop })), geoPath: await streetPath(ids, loop) });

// Two letters no other route's shuttles use, e.g. "Gate Link" -> GL.
async function fleetCode(routeName) {
  const used = new Set((await Vehicle.find().select('_id').lean()).map((v) => v._id.slice(0, 2)));
  const words = routeName.toUpperCase().match(/[A-Z]+/g) || [];
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const options = [words.map((w) => w[0]).join('').slice(0, 2), words.join('').slice(0, 2), ...letters.flatMap((a) => letters.map((b) => a + b))];
  return options.find((code) => code.length === 2 && !used.has(code));
}

// A route needs shuttles to appear on the live view: add any it is short of.
async function topUpFleet(route) {
  const fleet = await Vehicle.find({ route: route._id }).lean();
  const code = fleet[0]?._id.slice(0, 2) || await fleetCode(route.name);
  const taken = new Set(fleet.map((v) => v._id));
  const added = [];
  for (let n = 1; fleet.length + added.length < route.peakShuttles && n < 100; n++) {
    if (!taken.has(`${code}-${n}`)) added.push({ _id: `${code}-${n}`, route: route._id, benches: benchesFor(route.seats) });
  }
  if (added.length) await Vehicle.insertMany(added);
}

async function applyRouteChange(routeId, { stopsChanged = false } = {}) {
  await refreshNetwork();
  forgetKeys();
  await loadFleet();
  resetRoute(routeId);
  if (stopsChanged) await forgetRouteStats(routeId);
}

router.post('/routes', admin, asyncRoute(async (req, res) => {
  const data = parse(routeSchema, req.body);
  await checkRoute(data);
  const last = await Route.findOne().sort('-sortOrder');
  const route = await Route.create({
    ...data,
    lapMinutes: data.loop ? data.lapMinutes : undefined,
    _id: await newId(Route, data.name),
    sortOrder: (last?.sortOrder ?? -1) + 1,
    custom: true,
    ...(await routePaths(data.stops.map((s) => s.stop), data.loop)),
  });
  await topUpFleet(route);
  await applyRouteChange(route._id);
  res.status(201).location(`/api/routes/${route.id}`).json({ route: routeToJson(route) });
}));

router.put('/routes/:id', admin, asyncRoute(async (req, res) => {
  const data = parse(routeSchema, req.body);
  await checkRoute(data);
  const route = await Route.findById(req.params.id);
  if (!route) throw notFound('That route does not exist.');
  const order = data.stops.map((s) => s.stop);
  const stopsChanged = route.loop !== data.loop || route.stops.map((s) => s.stop).join() !== order.join();
  const seatsChanged = route.seats !== data.seats;
  route.set({ ...data, lapMinutes: data.loop ? data.lapMinutes : undefined, custom: true });
  // An unchanged stop order keeps the drawn path that follows the real roads.
  if (stopsChanged) route.set(await routePaths(order, data.loop));
  await route.save();
  if (seatsChanged) await Vehicle.updateMany({ route: route._id }, { benches: benchesFor(route.seats) });
  await topUpFleet(route);
  await applyRouteChange(route._id, { stopsChanged });
  res.json({ route: routeToJson(route) });
}));

router.delete('/routes/:id', admin, asyncRoute(async (req, res) => {
  const route = await Route.findById(req.params.id);
  if (!route) throw notFound('That route does not exist.');
  if ((await Route.countDocuments()) === 1) throw conflict('The last route cannot be deleted.');
  if (await Vehicle.exists({ route: route._id, driver: { $ne: null } })) {
    throw conflict('A driver is on one of its shuttles. Try again when the shift has ended.');
  }
  await Promise.all([Vehicle.deleteMany({ route: route._id }), StopEvent.deleteMany({ route: route._id })]);
  // Alerts stop naming it; one that named nothing else goes with it.
  for (const alert of await Alert.find({ routes: route._id })) {
    alert.routes = alert.routes.filter((r) => r !== route._id);
    if (alert.routes.length || alert.stops.length) await alert.save();
    else await alert.deleteOne();
  }
  await route.deleteOne();
  await applyRouteChange(route._id, { stopsChanged: true });
  res.status(204).end();
}));

export default router;
