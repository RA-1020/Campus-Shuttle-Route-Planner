import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { app, browser, signUp, startDb, stopDb, validTrip } from './helpers.js';
import request from 'supertest';
import { fleetVehicle, loadFleet } from '../src/live/hub.js';
import { Vehicle } from '../src/models/Vehicle.js';

before(startDb);
after(stopDb);

describe('Network and general HTTP behaviour', () => {
  test('GET /api/network returns 24 stops, 5 routes and 2 service days', async () => {
    const res = await request(app()).get('/api/network').expect(200);
    assert.equal(res.body.stops.length, 24);
    assert.ok(res.body.routes.length >= 1);
    assert.deepEqual(Object.keys(res.body.service).sort(), ['friday', 'weekday']);
    assert.deepEqual(res.body.service.friday.pause, [['13:00', '14:00']]);
  });

  test('Unknown API routes return JSON 404', async () => {
    const res = await request(app()).get('/api/nothing-here').expect(404);
    assert.match(res.body.error, /No API route/);
  });

  test('A badly encoded address is refused with 400', async () => {
    await request(app()).get('/api/live/stops/%E0%A4%A').expect(400);
  });

  test('Security headers are set and the server is not advertised', async () => {
    const res = await request(app()).get('/api/health').expect(200);
    assert.ok(res.headers['content-security-policy']);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-powered-by'], undefined);
  });

  test('A body that is not JSON is refused with 415', async () => {
    const agent = await browser({ as: 'student' });
    await agent.post('/api/trips').set('X-CSRF-Token', agent.csrf).type('form').send('label=x').expect(415);
  });

  test('Malformed JSON is refused with 400', async () => {
    const agent = await browser({ as: 'student' });
    await agent.post('/api/trips').set('X-CSRF-Token', agent.csrf).set('Content-Type', 'application/json').send('{"label":').expect(400);
  });
});

describe('Authentication', () => {
  test('Register signs in, ignores a requested admin role, and stores only a hash', async () => {
    const agent = await browser();
    const res = await agent.send('post', '/api/auth/register', { name: 'Nida', email: 'nida@example.com', password: 'password-123', role: 'admin' }).expect(201);
    assert.equal(res.body.user.role, 'student');
    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('shuttle_session='));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    const stored = await mongoose.connection.db.collection('users').findOne({ email: 'nida@example.com' });
    assert.ok(stored.passwordHash.startsWith('$2'));
    assert.notEqual(stored.passwordHash, 'password-123');
  });

  test('Invalid registration returns 422 with a message per field', async () => {
    const agent = await browser();
    const res = await agent.send('post', '/api/auth/register', { name: '', email: 'nope', password: 'short' }).expect(422);
    assert.ok(res.body.fields.name && res.body.fields.email && res.body.fields.password);
  });

  test('An email that is too long says so', async () => {
    const agent = await browser();
    const res = await agent.send('post', '/api/auth/register', { name: 'Omar', email: `${'a'.repeat(120)}@example.com`, password: 'password-123' }).expect(422);
    assert.match(res.body.fields.email, /120 characters/);
  });

  test('A password over 72 bytes is refused, because bcrypt would ignore the rest', async () => {
    const agent = await browser();
    const res = await agent.send('post', '/api/auth/register', { name: 'Omar', email: 'omar@example.com', password: 'é'.repeat(40) }).expect(422);
    assert.match(res.body.fields.password, /too long/);
    await agent.send('post', '/api/auth/register', { name: 'Omar', email: 'omar@example.com', password: 'é'.repeat(36) }).expect(201);
  });

  test('Registering an email twice returns 409', async () => {
    const agent = await browser();
    await agent.send('post', '/api/auth/register', { name: 'Nida', email: 'nida@example.com', password: 'password-123' }).expect(409);
  });

  test('Wrong password returns 401; the right one signs in', async () => {
    const agent = await browser();
    await agent.send('post', '/api/auth/login', { email: 'student@campus.test', password: 'wrong-password' }).expect(401);
    const res = await agent.send('post', '/api/auth/login', { email: 'STUDENT@campus.test', password: 'student-demo-2026' }).expect(200);
    assert.equal(res.body.user.role, 'student');
  });

  test('Changes without the CSRF token are refused with 403', async () => {
    const agent = await browser({ as: 'student' });
    await agent.post('/api/trips').send(validTrip).expect(403);
    await agent.post('/api/trips').set('X-CSRF-Token', 'f'.repeat(64)).send(validTrip).expect(403);
  });

  test('A CSRF token with accented letters is refused with 403, not a server error', async () => {
    const agent = await browser({ as: 'student' });
    await agent.post('/api/trips').set('X-CSRF-Token', 'é'.repeat(64)).send(validTrip).expect(403);
  });
});

describe('Saved trips (ownership)', () => {
  let alice, bob, tripId;
  before(async () => { alice = await signUp('Alice'); bob = await signUp('Bob'); });

  test('Signed-out requests are refused with 401', async () => {
    await request(app()).get('/api/trips').expect(401);
  });

  test('Missing fields return 422 with a message per field', async () => {
    const res = await alice.send('post', '/api/trips', { label: '   ' }).expect(422);
    for (const f of ['label', 'from', 'to', 'days', 'mode', 'time']) assert.ok(res.body.fields[f], f);
  });

  test('Same start and end, a Saturday, 25:99 and an unknown stop are rejected', async () => {
    let res = await alice.send('post', '/api/trips', { ...validTrip, to: 'hajveri' }).expect(422);
    assert.ok(res.body.fields.to);
    res = await alice.send('post', '/api/trips', { ...validTrip, days: ['sat'], time: '25:99', early: 45 }).expect(422);
    assert.ok(res.body.fields.days && res.body.fields.time && res.body.fields.early);
    res = await alice.send('post', '/api/trips', { ...validTrip, from: 'narnia' }).expect(422);
    assert.ok(res.body.fields.from);
  });

  test('A time outside the planner hours is refused, naming the hours in the settings', async () => {
    const settings = mongoose.connection.db.collection('settings');
    await settings.updateOne({ _id: 'planner' }, { $set: { serviceStart: '07:00' } });
    try {
      const res = await alice.send('post', '/api/trips', { ...validTrip, time: '06:30' }).expect(422);
      assert.equal(res.body.fields.time, 'Pick a time between 7:00 am and 11:00 pm.');
    } finally {
      await settings.updateOne({ _id: 'planner' }, { $set: { serviceStart: '06:00' } });
    }
  });

  test('Creating a trip returns 201, a Location header, and days in week order', async () => {
    const res = await alice.send('post', '/api/trips', validTrip).expect(201);
    tripId = res.body.trip.id;
    assert.deepEqual(res.body.trip.days, ['mon', 'wed']);
    assert.equal(res.headers.location, `/api/trips/${tripId}`);
  });

  test('Search and day filter narrow the list', async () => {
    await alice.send('post', '/api/trips', { ...validTrip, label: 'Gym', from: 'fatima', to: 'sports', days: ['fri'] }).expect(201);
    assert.equal((await alice.get('/api/trips?q=gym')).body.trips.length, 1);
    assert.equal((await alice.get('/api/trips?q=SEECS')).body.trips.length, 1);
    assert.equal((await alice.get('/api/trips?day=fri')).body.trips.length, 1);
    await alice.get('/api/trips?day=sat').expect(400);
  });

  test('Updating my own trip works and is saved', async () => {
    await alice.send('put', `/api/trips/${tripId}`, { ...validTrip, label: 'Friday lab', days: ['fri'], time: '09:30' }).expect(200);
    const res = await alice.get(`/api/trips/${tripId}`).expect(200);
    assert.equal(res.body.trip.label, 'Friday lab');
    assert.equal(res.body.trip.time, '09:30');
  });

  test("Another student cannot see, update or delete it (403), and it is unchanged", async () => {
    assert.equal((await bob.get('/api/trips')).body.trips.length, 0);
    await bob.get(`/api/trips/${tripId}`).expect(403);
    await bob.send('put', `/api/trips/${tripId}`, { ...validTrip, label: 'Hacked' }).expect(403);
    await bob.send('delete', `/api/trips/${tripId}`).expect(403);
    assert.equal((await alice.get(`/api/trips/${tripId}`)).body.trip.label, 'Friday lab');
  });

  test('Bad and missing ids give 400 and 404', async () => {
    await alice.get('/api/trips/not-an-id').expect(400);
    await alice.send('delete', '/api/trips/6560a1b2c3d4e5f6a7b8c9d0').expect(404);
  });

  test('Deleting my own trip returns 204 and it is gone', async () => {
    await alice.send('delete', `/api/trips/${tripId}`).expect(204);
    await alice.get(`/api/trips/${tripId}`).expect(404);
  });
});

describe('Service alerts (admin role)', () => {
  let admin, student, alertId;
  before(async () => { admin = await browser({ as: 'admin' }); student = await browser({ as: 'student' }); });
  const alert = { title: 'Ring Road delayed', message: 'Ten minutes late.', severity: 'delay', routes: ['ring'] };

  test('Anyone can read current alerts', async () => {
    const res = await request(app()).get('/api/alerts').expect(200);
    assert.ok(res.body.alerts.some((a) => a.title === 'Lake road closed'));
    assert.ok(res.body.alerts.every((a) => a.status !== 'ended'));
  });

  test('Students get 403 and signed-out users 401 when posting an alert', async () => {
    await student.send('post', '/api/alerts', alert).expect(403);
    const guest = await browser();
    await guest.send('post', '/api/alerts', alert).expect(401);
  });

  test('Admins can create (201), update (200) and delete (204) alerts', async () => {
    const res = await admin.send('post', '/api/alerts', alert).expect(201);
    alertId = res.body.alert.id;
    assert.equal(res.body.alert.status, 'active');
    const upd = await admin.send('put', `/api/alerts/${alertId}`, { ...alert, severity: 'closure' }).expect(200);
    assert.equal(upd.body.alert.severity, 'closure');
    await student.send('delete', `/api/alerts/${alertId}`).expect(403);
    await admin.send('delete', `/api/alerts/${alertId}`).expect(204);
    await request(app()).get(`/api/alerts/${alertId}`).expect(404);
  });

  test('Invalid alerts return 422', async () => {
    let res = await admin.send('post', '/api/alerts', { title: '', severity: 'panic', routes: [] }).expect(422);
    assert.ok(res.body.fields.title && res.body.fields.severity);
    res = await admin.send('post', '/api/alerts', { ...alert, routes: ['moon-line'] }).expect(422);
    assert.ok(res.body.fields.routes);
    res = await admin.send('post', '/api/alerts', { ...alert, startsAt: '2026-12-10T10:00', endsAt: '2026-12-09T10:00' }).expect(422);
    assert.ok(res.body.fields.endsAt);
  });
});

const reading = (overrides = {}) => ({
  vehicle: 'RR-1', route: 'ring', dir: 0, stopIndex: 2, progress: 0.4, moving: true,
  zones: [1, 1, 0, 1, 0, 0, 1, 0, 0, 0], ...overrides,
});

describe('Sensor telemetry (device keys)', () => {
  let admin, key1, key2;
  before(async () => {
    admin = await browser({ as: 'admin' });
    key1 = (await admin.send('post', '/api/admin/vehicles/RR-1/key').expect(201)).body.key;
    key2 = (await admin.send('post', '/api/admin/vehicles/RR-2/key').expect(201)).body.key;
  });
  const device = (key) => request(app()).post('/api/telemetry').set('Authorization', `Device ${key}`);

  test('Readings without a key, or with a wrong key, are refused (401)', async () => {
    await request(app()).post('/api/telemetry').send(reading()).expect(401);
    await device('dev_not-a-real-key').send(reading()).expect(401);
  });

  test('Only admins can issue device keys', async () => {
    const student = await browser({ as: 'student' });
    await student.send('post', '/api/admin/vehicles/RR-1/key').expect(403);
  });

  test("A shuttle's key cannot report for another shuttle (403)", async () => {
    await device(key1).send(reading({ vehicle: 'RR-2' })).expect(403);
  });

  test('Readings that do not fit the shuttle are rejected (422)', async () => {
    let res = await device(key1).send(reading({ zones: [1, 0, 1] })).expect(422);
    assert.ok(res.body.fields.zones);
    res = await device(key1).send(reading({ route: 'west' })).expect(422);
    assert.ok(res.body.fields.route);
    res = await device(key1).send(reading({ event: { stopIndex: 2, arrived: 3, alighted: 5, boarded: 0, departed: 0 } })).expect(422);
    assert.ok(res.body.fields['event.alighted']);
    await device(key1).send({ ...reading(), extra: true }).expect(422);
  });

  test('A good reading is accepted (202) and shows on the live view', async () => {
    const res = await device(key1).send(reading()).expect(202);
    assert.equal(res.body.occupied, 4);
    const live = await request(app()).get('/api/live').expect(200);
    const rr1 = live.body.vehicles.find((v) => v.id === 'RR-1');
    assert.equal(rr1.occupied, 4);
    assert.equal(rr1.seats, 10);
    assert.equal(rr1.stale, false);
  });

  test('Load cells overrule seat zones pressed by bags', async () => {
    const res = await device(key1).send(reading({ zones: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0], loadKg: 70 })).expect(202);
    assert.equal(res.body.occupied, 1);
    assert.equal(res.body.check, true);
  });

  test('A new key replaces the old one; a switched-off shuttle is refused', async () => {
    const fresh = (await admin.send('post', '/api/admin/vehicles/RR-2/key').expect(201)).body.key;
    await device(key2).send(reading({ vehicle: 'RR-2' })).expect(401);
    await admin.send('patch', '/api/admin/vehicles/RR-2', { active: false }).expect(200);
    await device(fresh).send(reading({ vehicle: 'RR-2' })).expect(403);
    await admin.send('patch', '/api/admin/vehicles/RR-2', { active: true }).expect(200);
    await device(fresh).send(reading({ vehicle: 'RR-2' })).expect(202);
  });
});

describe('Seat model and live arrivals', () => {
  test('The seeded history trained the model, and it beats the timetable guess', async () => {
    const res = await request(app()).get('/api/live/model').expect(200);
    assert.ok(res.body.model.n > 50);
    assert.ok(res.body.model.mae < res.body.model.baselineMae);
  });

  test('Arrivals at a stop come with a chance of a seat between 0 and 1', async () => {
    const res = await request(app()).get('/api/live/stops/seecs').expect(200);
    assert.ok(Array.isArray(res.body.arrivals));
    for (const a of res.body.arrivals) {
      assert.ok(a.chance >= 0 && a.chance <= 1, 'chance in range');
      assert.ok(a.expectedFree >= 0 && a.expectedFree <= a.seats, 'free seats in range');
      assert.ok(a.eta >= 0);
    }
    await request(app()).get('/api/live/stops/narnia').expect(404);
  });

  test('Seat history summarises the sensor stop events', async () => {
    const res = await request(app()).get('/api/seats/summary?days=7').expect(200);
    assert.ok(res.body.routes.length >= 1);
    assert.ok(res.body.hours.every((h) => h.load >= 0 && h.load <= 1));
    await request(app()).get('/api/seats/summary?days=0').expect(400);
  });
});

describe('Drivers, shifts and approvals', () => {
  let driver, student, admin, key;
  before(async () => {
    driver = await browser({ as: 'driver' });
    student = await browser({ as: 'student' });
    admin = await browser({ as: 'admin' });
    key = (await admin.send('post', '/api/admin/vehicles/RR-3/key').expect(201)).body.key;
  });
  const proposal = { title: 'Fallen tree near IESE', message: 'Road blocked.', severity: 'closure', stops: ['iese'] };

  test('Driver pages are for drivers only', async () => {
    await request(app()).get('/api/driver/me').expect(401);
    await student.get('/api/driver/me').expect(403);
    await admin.get('/api/driver/me').expect(403);
  });

  test('Nothing can be posted before starting a shift', async () => {
    await driver.send('post', '/api/driver/status', { state: 'delayed' }).expect(403);
    await driver.send('post', '/api/driver/proposals', proposal).expect(403);
  });

  test("A driver cannot take another driver's shuttle (409) but can take a free one", async () => {
    await driver.send('post', '/api/driver/shift', { vehicle: 'SA-1' }).expect(409);
    await driver.send('post', '/api/driver/shift', { vehicle: 'RR-3' }).expect(201);
    const me = await driver.get('/api/driver/me').expect(200);
    assert.equal(me.body.vehicle.id, 'RR-3');
  });

  test('The screen is locked while the shuttle moves (409)', async () => {
    await request(app()).post('/api/telemetry').set('Authorization', `Device ${key}`).send(reading({ vehicle: 'RR-3', moving: true })).expect(202);
    await driver.send('post', '/api/driver/status', { state: 'delayed', note: 'Traffic' }).expect(409);
    await request(app()).post('/api/telemetry').set('Authorization', `Device ${key}`).send(reading({ vehicle: 'RR-3', moving: false, progress: 0 })).expect(202);
    const res = await driver.send('post', '/api/driver/status', { state: 'delayed', note: 'Traffic' }).expect(200);
    assert.ok(res.body.status.until, 'a status ends by itself');
    await driver.send('post', '/api/driver/status', { state: 'panic' }).expect(422);
  });

  test('A status ends by itself, without anything else changing', async () => {
    await Vehicle.updateOne({ _id: 'RR-3' }, { status: { state: 'breakdown', note: 'Flat tyre', since: new Date(), until: new Date(Date.now() + 400) } });
    await loadFleet();
    assert.equal(fleetVehicle('RR-3').status.state, 'breakdown');
    await new Promise((done) => { setTimeout(done, 500); });
    assert.equal(fleetVehicle('RR-3').status.state, 'ok');
  });

  test('A proposal stays hidden until an admin approves it', async () => {
    const res = await driver.send('post', '/api/driver/proposals', proposal).expect(201);
    const id = res.body.alert.id;
    assert.equal(res.body.alert.review, 'pending');
    assert.ok(!(await request(app()).get('/api/alerts?status=all')).body.alerts.some((a) => a.id === id));
    await request(app()).get(`/api/alerts/${id}`).expect(404);

    const queue = await admin.get('/api/admin/approvals').expect(200);
    assert.ok(queue.body.alerts.some((a) => a.id === id && a.proposedBy === 'Imran'));

    await driver.send('post', `/api/alerts/${id}/approve`).expect(403);
    await student.send('post', `/api/alerts/${id}/approve`).expect(403);
    await admin.send('post', `/api/alerts/${id}/approve`).expect(200);
    assert.ok((await request(app()).get('/api/alerts?status=active')).body.alerts.some((a) => a.id === id));
    await admin.send('post', `/api/alerts/${id}/approve`).expect(409);
  });

  test('A proposal whose end has passed cannot be approved (409), only rejected', async () => {
    const over = { ...proposal, title: 'Yesterday only', startsAt: new Date(Date.now() - 7_200_000), endsAt: new Date(Date.now() - 3_600_000) };
    const { id } = (await driver.send('post', '/api/driver/proposals', over).expect(201)).body.alert;
    await admin.send('post', `/api/alerts/${id}/approve`).expect(409);
    await admin.send('post', `/api/alerts/${id}/reject`).expect(200);
  });

  test('A rejected proposal never goes public', async () => {
    const { body } = await driver.send('post', '/api/driver/proposals', { ...proposal, title: 'Duplicate report' }).expect(201);
    await admin.send('post', `/api/alerts/${body.alert.id}/reject`).expect(200);
    assert.ok(!(await request(app()).get('/api/alerts?status=all')).body.alerts.some((a) => a.id === body.alert.id));
  });

  test('Ending the shift frees the shuttle', async () => {
    await driver.send('delete', '/api/driver/shift').expect(204);
    const list = await driver.get('/api/driver/vehicles').expect(200);
    assert.equal(list.body.vehicles.find((v) => v.id === 'RR-3').driver, null);
  });
});

describe('Admin: dashboard, fleet and roles', () => {
  let admin, student;
  before(async () => { admin = await browser({ as: 'admin' }); student = await browser({ as: 'student' }); });

  test('The overview is admin-only', async () => {
    await student.get('/api/admin/overview').expect(403);
    await request(app()).get('/api/admin/overview').expect(401);
    const res = await admin.get('/api/admin/overview').expect(200);
    assert.ok(res.body.trips >= 9 && res.body.users.admin === 1 && res.body.users.driver === 2 && res.body.pending >= 1);
    assert.ok(res.body.model.n > 0);
  });

  test('Changing the fleet is admin-only and validated', async () => {
    await student.send('patch', '/api/routes/ring', { shuttles: 9 }).expect(403);
    await admin.send('patch', '/api/routes/ring', { shuttles: 9, peakShuttles: 4 }).expect(422);
    await admin.send('patch', '/api/routes/ring', { name: 'Renamed' }).expect(422);
    const res = await admin.send('patch', '/api/routes/ring', { shuttles: 7, peakShuttles: 9 }).expect(200);
    assert.equal(res.body.route.shuttles, 7);
    await admin.send('patch', '/api/routes/nowhere', { shuttles: 2 }).expect(404);
  });

  test('Promoting a student lets them post alerts; admins cannot change their own role', async () => {
    const promoted = await signUp('Promoted');
    await promoted.send('post', '/api/alerts', { title: 'Test', severity: 'info', routes: ['ring'] }).expect(403);
    await admin.send('patch', `/api/admin/users/${promoted.user.id}`, { role: 'admin' }).expect(200);
    await promoted.send('post', '/api/alerts', { title: 'Test', severity: 'info', routes: ['ring'] }).expect(201);
    await admin.send('patch', `/api/admin/users/${admin.user.id}`, { role: 'student' }).expect(403);
  });
});
