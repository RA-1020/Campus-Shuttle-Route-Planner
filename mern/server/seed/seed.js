// Loads the shuttle network and demo data.
//   npm run seed        reset everything
// The server also calls seedIfEmpty() on start, so a new database just works.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { Route, ServiceDay, Settings, Stop } from '../src/models/Network.js';
import { User } from '../src/models/User.js';
import { Trip } from '../src/models/Trip.js';
import { Alert } from '../src/models/Alert.js';
import { Vehicle } from '../src/models/Vehicle.js';
import { Shift } from '../src/models/Shift.js';
import { StopEvent } from '../src/models/StopEvent.js';
import { StopStat } from '../src/models/StopStat.js';
import { refreshNetwork } from '../src/live/network.js';
import { loadFleet } from '../src/live/hub.js';
import { pretrain } from '../src/live/pretrain.js';
import { saveModel } from '../src/live/model.js';
import { checkGeo, withGeo } from './geo-check.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const baseNetwork = JSON.parse(fs.readFileSync(path.join(here, 'network.json'), 'utf8'));
// Street-map coordinates live in geo.json (from OpenStreetMap, checked by geo-check.js).
const geoFile = path.join(here, 'geo.json');
const geo = fs.existsSync(geoFile) ? JSON.parse(fs.readFileSync(geoFile, 'utf8')) : null;
const network = geo ? withGeo(baseNetwork, geo) : baseNetwork;

export const DEMO = {
  admin: { name: 'Shuttle Office', email: 'admin@campus.test', password: process.env.SEED_ADMIN_PASSWORD || 'admin-demo-2026', role: 'admin' },
  student: { name: 'Ayesha', email: 'student@campus.test', password: process.env.SEED_STUDENT_PASSWORD || 'student-demo-2026', role: 'student' },
  driver: { name: 'Imran', email: 'driver@campus.test', password: process.env.SEED_DRIVER_PASSWORD || 'driver-demo-2026', role: 'driver' },
};

const CODES = { ring: 'RR', scholars: 'SA', luqman: 'LA', west: 'WH', lake: 'LR' };

// Golf-cart shuttles: a front bench beside the driver and long benches behind,
// each split into seat-width sensor zones.
function benchesFor(seats) {
  const benches = [{ label: 'Front', zones: Math.min(2, seats) }];
  let left = seats - benches[0].zones;
  const names = ['Middle', 'Rear', 'Back'];
  for (let i = 0; left > 0; i++) {
    const zones = Math.min(4, left);
    benches.push({ label: names[i] || `Bench ${i + 2}`, zones });
    left -= zones;
  }
  return benches;
}

export async function seedNetwork() {
  await Promise.all([Stop.deleteMany({}), Route.deleteMany({}), ServiceDay.deleteMany({}), Settings.deleteMany({})]);
  await Settings.create({ _id: 'planner', ...network.settings });
  await Stop.insertMany(network.stops.map(({ id, ...s }) => ({ _id: id, ...s })));
  await Route.insertMany(network.routes.map((r, i) => ({
    _id: r.id, name: r.name, color: r.color, loop: r.loop, lapMinutes: r.lapMinutes,
    shuttles: r.shuttles, peakShuttles: r.peakShuttles, seats: r.seats, sortOrder: i,
    stops: r.stops.map(([stop, minutes]) => ({ stop, minutes })),
    path: r.path.map((p) => (typeof p === 'string' ? { stop: p } : { x: p[0], y: p[1] })),
    ...(r.geoPath && { geoPath: r.geoPath.map((p) => (typeof p === 'string' ? { stop: p } : { lng: p[0], lat: p[1] })) }),
  })));
  await ServiceDay.insertMany(Object.entries(network.service).map(([id, d]) => ({
    _id: id, label: d.label, first: d.first, last: d.last,
    windows: [
      ...d.peaks.map(([starts, ends, flow]) => ({ kind: 'peak', starts, ends, flow })),
      ...d.pause.map(([starts, ends]) => ({ kind: 'pause', starts, ends })),
    ],
  })));
}


export async function seedDemo() {
  await Promise.all([User.deleteMany({}), Trip.deleteMany({}), Alert.deleteMany({}), Vehicle.deleteMany({}), Shift.deleteMany({}), StopEvent.deleteMany({}), StopStat.deleteMany({})]);

  const users = {};
  for (const [key, u] of Object.entries(DEMO)) {
    const user = new User({ name: u.name, email: u.email, role: u.role });
    await user.setPassword(u.password);
    users[key] = await user.save();
  }
  const riders = [];
  for (const name of ['Hamza', 'Sara', 'Bilal', 'Zainab', 'Usman', 'Mariam']) {
    const rider = new User({ name, email: `${name.toLowerCase()}@campus.test`, role: 'student' });
    await rider.setPassword(`${name.toLowerCase()}-demo-2026`);
    riders.push(await rider.save());
  }

  await Trip.insertMany([
    { user: users.student._id, label: 'Monday lab', from: 'hajveri', to: 'seecs', days: ['mon', 'wed'], mode: 'arrive', time: '08:00', early: 5 },
    { user: users.student._id, label: 'Lunch back to the hostel', from: 'nbs', to: 'zakaria', days: ['mon', 'tue', 'wed', 'thu', 'fri'], mode: 'depart', time: '13:00', early: 5 },
    { user: users.student._id, label: 'Friday Jummah', from: 'seecs', to: 'rumi', days: ['fri'], mode: 'arrive', time: '12:45', early: 5 },
    ...riders.map((r, i) => ({ user: r._id, label: 'Morning class', from: ['fatima', 'ayesha', 'hajveri', 'zakaria', 'maryam', 'liaquat'][i],
      to: ['seecs', 'nbs', 'smme', 'seecs', 'scme', 'nbs'][i], days: ['mon', 'tue', 'wed', 'thu', 'fri'], mode: 'arrive', time: '08:30', early: 5 })),
  ]);

  const kashif = new User({ name: 'Kashif', email: 'kashif@campus.test', role: 'driver' });
  await kashif.setPassword('kashif-demo-2026');
  await kashif.save();

  // The fleet: as many shuttles per route as run at rush hour, each with a device key.
  const routes = await Route.find().sort('sortOrder');
  const keys = {};
  const vehicles = [];
  for (const route of routes) {
    for (let i = 1; i <= route.peakShuttles; i++) {
      const vehicle = new Vehicle({ _id: `${CODES[route._id] || route._id.slice(0, 2).toUpperCase()}-${i}`, route: route._id, benches: benchesFor(route.seats) });
      keys[vehicle._id] = { key: vehicle.issueKey(), route: route._id, seats: route.seats };
      vehicles.push(vehicle);
    }
  }
  vehicles.find((v) => v._id === 'SA-1').driver = kashif._id;
  await Vehicle.insertMany(vehicles);
  await Shift.create({ driver: kashif._id, vehicle: 'SA-1' });
  try {
    if (process.env.NODE_ENV !== 'test') fs.writeFileSync(path.join(here, '..', '.device-keys.json'), JSON.stringify(keys, null, 2));
  } catch { /* read-only disk: keys can be reissued from the dashboard */ }

  const now = Date.now();
  await Alert.insertMany([
    { title: 'Lake road closed', severity: 'info', routes: ['west'], stops: ['liaquat'],
      message: 'The road from the Attar hostels over NUST Lake to SEECS is closed. West Hostels now ends at Hajveri; change to Ring Road at Fatima Hostels (old Rumi blocks).',
      startsAt: new Date(now - 14 * 86_400_000), createdBy: users.admin._id },
    { title: 'Sports Complex stop closed for the gala', severity: 'closure', stops: ['sports'],
      message: 'Shuttles will not stop at the Sports Complex during the sports gala.',
      startsAt: new Date(now + 2 * 86_400_000), endsAt: new Date(now + 3 * 86_400_000), createdBy: users.admin._id },
    { title: 'Roadworks by the Main Office', severity: 'delay', routes: ['scholars'], source: 'driver', review: 'pending', vehicle: 'SA-1',
      message: 'One lane closed by the Main Office. Expect a few minutes extra on the Gate 2 Link.',
      startsAt: new Date(now - 10 * 60_000), createdBy: kashif._id },
  ]);

  // History: eight past service days of sensor stop events, and a trained seat model.
  await refreshNetwork();
  const fleet = await loadFleet();
  const events = pretrain(fleet, { days: Number(process.env.SEED_HISTORY_DAYS) || 8 });
  for (let i = 0; i < events.length; i += 5000) await StopEvent.insertMany(events.slice(i, i + 5000), { ordered: false });
  await saveModel();
  return { users: 4 + riders.length, vehicles: vehicles.length, events: events.length };
}

// Brings an existing database's street-map coordinates up to date with geo.json,
// so a deployed app gets the map without being reseeded. Safe to run every start.
export async function syncGeo(data = geo) {
  if (!data) return { updated: false, reason: 'no geo.json' };
  const problems = checkGeo(baseNetwork, data);
  if (problems.length) {
    console.warn(`Street map geodata skipped (${problems.length} problems):`, problems.slice(0, 5).join('; '));
    return { updated: false, problems };
  }
  const stopOps = Object.entries(data.stops).map(([id, [lng, lat]]) => ({ updateOne: { filter: { _id: id }, update: { $set: { lng, lat } } } }));
  const routeOps = Object.entries(data.routes).map(([id, p]) => ({
    updateOne: { filter: { _id: id }, update: { $set: { geoPath: p.map((e) => (typeof e === 'string' ? { stop: e } : { lng: e[0], lat: e[1] })) } } },
  }));
  await Stop.bulkWrite(stopOps);
  await Route.bulkWrite(routeOps);
  return { updated: true };
}

// Stops that were merged or removed when the routes moved onto the real roads (layouts 2 and 3),
// and the stop that now serves their riders.
const REPLACED_STOPS = { conc2: 'seecs', office: 'conc3', igis: 'iese', attar: 'liaquat' };
// Names that changed with them, so older alert messages still read right.
const RENAMED_TEXT = [
  ['West Hostels now ends at Attar', 'West Hostels now ends at Hajveri'],
  ['the Old Rumi blocks', 'Fatima Hostels (old Rumi blocks)'],
  ['on Scholars Avenue', 'on the Gate 2 Link'],
];

// Brings an existing database's stops and routes up to the current edition of network.json
// (its settings.layoutVersion), so the deployed app changes without losing users, trips,
// alerts or sensor history. Each route keeps its colour, fleet size and seats, which admins
// may have edited; its stops, times and paths come from the file. Runs once per edition.
export async function syncLayout() {
  const wanted = network.settings.layoutVersion || 1;
  const stored = (await Settings.findById('planner').lean())?.layoutVersion || 1;
  if (stored >= wanted) return { updated: false };

  const ids = network.stops.map((s) => s.id);
  await Stop.bulkWrite(network.stops.map(({ id, ...s }) => ({ replaceOne: { filter: { _id: id }, replacement: { _id: id, ...s }, upsert: true } })));
  for (const r of network.routes) {
    await Route.updateOne({ _id: r.id }, { $set: {
      name: r.name, loop: r.loop, lapMinutes: r.lapMinutes,
      stops: r.stops.map(([stop, minutes]) => ({ stop, minutes })),
      path: r.path.map((p) => (typeof p === 'string' ? { stop: p } : { x: p[0], y: p[1] })),
      ...(r.geoPath && { geoPath: r.geoPath.map((p) => (typeof p === 'string' ? { stop: p } : { lng: p[0], lat: p[1] })) }),
    } });
  }
  for (const [old, now] of Object.entries(REPLACED_STOPS)) {
    await Trip.updateMany({ from: old }, { $set: { from: now } });
    await Trip.updateMany({ to: old }, { $set: { to: now } });
    await Alert.updateMany({ stops: old }, { $set: { 'stops.$[s]': now } }, { arrayFilters: [{ s: old }] });
  }
  await Trip.deleteMany({ $expr: { $eq: ['$from', '$to'] } }); // a trip whose two ends were merged
  for (const alert of await Alert.find({ $or: RENAMED_TEXT.map(([old]) => ({ message: { $regex: old } })) })) {
    alert.message = RENAMED_TEXT.reduce((text, [old, now]) => text.replaceAll(old, now), alert.message);
    await alert.save();
  }
  await Stop.deleteMany({ _id: { $nin: ids } });
  await Settings.updateOne({ _id: 'planner' }, { $set: { ...network.settings } }, { upsert: true });
  console.log(`Network layout updated to edition ${wanted}.`);
  return { updated: true };
}

export async function seedIfEmpty() {
  if (await Stop.estimatedDocumentCount() === 0) {
    await seedNetwork();
    await seedDemo();
    console.log('Empty database: loaded the shuttle network and demo data.');
  }
}

// Run directly: reset everything.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/campus-shuttle';
  await mongoose.connect(uri);
  await seedNetwork();
  const demo = await seedDemo();
  console.log(`Seeded ${network.stops.length} stops, ${network.routes.length} routes, ${demo.vehicles} shuttles, ${demo.users} users and ${demo.events} sensor stop events.`);
  console.log('Device keys for npm run devices: server/.device-keys.json');
  console.log(`Admin: ${DEMO.admin.email}  Driver: ${DEMO.driver.email}  Student: ${DEMO.student.email} (passwords in .env or the README)`);
  await mongoose.disconnect();
}
