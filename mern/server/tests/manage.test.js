// Stop and route administration.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { browser, startDb, stopDb } from './helpers.js';
import { syncGeo } from '../seed/seed.js';
import { loadFleet, simulatorTick, snapshot } from '../src/live/hub.js';
import { refreshNetwork } from '../src/live/network.js';

describe('Admin: stops and routes', () => {
  let admin;
  let student;
  let stopId;
  let routeId;

  const stop = { name: 'Gate 3', kind: 'gate', x: 500, y: 400 };
  const route = () => ({
    name: 'Gate Link', color: '#336699', loop: false, shuttles: 2, peakShuttles: 3, seats: 10,
    stops: [{ stop: stopId, minutes: 0 }, { stop: 'seecs', minutes: 4 }],
  });
  const network = async () => (await student.get('/api/network')).body;

  before(async () => {
    await startDb();
    admin = await browser({ as: 'admin' });
    student = await browser({ as: 'student' });
  });
  after(stopDb);

  it('is for admins only', async () => {
    assert.equal((await student.send('post', '/api/stops', stop)).status, 403);
    assert.equal((await student.send('delete', '/api/routes/ring')).status, 403);
    assert.equal((await (await browser()).send('post', '/api/routes', {})).status, 401);
  });

  it('adds a stop (201) and estimates its place on the street map', async () => {
    const res = await admin.send('post', '/api/stops', stop);
    assert.equal(res.status, 201);
    stopId = res.body.stop.id;
    assert.equal(stopId, 'gate-3');
    const saved = (await network()).stops.find((s) => s.id === stopId);
    assert.ok(Number.isFinite(saved.lng) && Number.isFinite(saved.lat));
  });

  it('refuses a bad stop (422) and a repeated name (409)', async () => {
    const bad = await admin.send('post', '/api/stops', { name: '', kind: 'moon', x: 5000, y: 1 });
    assert.equal(bad.status, 422);
    assert.deepEqual(Object.keys(bad.body.fields).sort(), ['kind', 'name', 'x']);
    assert.equal((await admin.send('post', '/api/stops', stop)).status, 409);
  });

  it('adds a route with its shuttles', async () => {
    const res = await admin.send('post', '/api/routes', route());
    assert.equal(res.status, 201);
    routeId = res.body.route.id;
    const fleet = (await admin.get('/api/admin/vehicles')).body.vehicles.filter((v) => v.route === routeId);
    assert.equal(fleet.length, 3);
    assert.ok((await network()).routes.some((r) => r.id === routeId));
  });

  it('refuses stops that are repeated, unknown or out of time order (422)', async () => {
    for (const stops of [
      [{ stop: stopId, minutes: 0 }, { stop: stopId, minutes: 2 }],
      [{ stop: stopId, minutes: 0 }, { stop: 'nowhere', minutes: 2 }],
      [{ stop: stopId, minutes: 0 }, { stop: 'seecs', minutes: 0 }],
    ]) {
      const res = await admin.send('post', '/api/routes', { ...route(), name: 'Broken', stops });
      assert.equal(res.status, 422);
      assert.ok(res.body.fields.stops);
    }
  });

  it('edits a route and a stop', async () => {
    const changed = await admin.send('put', `/api/routes/${routeId}`, { ...route(), name: 'Gate Express', peakShuttles: 4 });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.route.name, 'Gate Express');
    assert.equal((await admin.send('put', `/api/stops/${stopId}`, { ...stop, name: 'Gate Three' })).status, 200);
    assert.ok((await network()).stops.some((s) => s.name === 'Gate Three'));
  });

  it('keeps admin changes when the server syncs seed geodata', async () => {
    const ring = (await network()).routes.find((r) => r.id === 'ring');
    const body = {
      name: ring.name, color: ring.color, loop: ring.loop, lapMinutes: ring.lapMinutes,
      shuttles: ring.shuttles, peakShuttles: ring.peakShuttles, seats: ring.seats,
      stops: [...ring.stops].map(([id, minutes]) => ({ stop: id, minutes })).slice(0, -1),
    };
    assert.equal((await admin.send('put', '/api/routes/ring', body)).status, 200);
    const before = (await network()).routes.find((r) => r.id === 'ring').geoPath;
    await syncGeo();
    assert.deepEqual((await network()).routes.find((r) => r.id === 'ring').geoPath, before);
  });

  it('never shows more riders than seats after seats are lowered', async () => {
    await refreshNetwork();
    await loadFleet();
    const rushHour = new Date('2026-12-21T03:45:00Z'); // Monday 8:45 am on campus
    await simulatorTick(rushHour);
    const luqman = (await network()).routes.find((r) => r.id === 'luqman');
    const res = await admin.send('put', '/api/routes/luqman', {
      name: luqman.name, color: luqman.color, loop: luqman.loop,
      shuttles: luqman.shuttles, peakShuttles: luqman.peakShuttles, seats: 4,
      stops: luqman.stops.map(([id, minutes]) => ({ stop: id, minutes })),
    });
    assert.equal(res.status, 200);
    const later = new Date(rushHour.getTime() + 30_000);
    await simulatorTick(later);
    const running = snapshot(later).vehicles.filter((v) => v.route === 'luqman');
    assert.ok(running.length > 0);
    for (const v of running) assert.ok(v.occupied <= 4 && v.zones.length === 4, `${v.id}: ${v.occupied} in ${v.zones.length}`);
  });

  it('will not delete a stop that is in use (409)', async () => {
    const res = await admin.send('delete', `/api/stops/${stopId}`);
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Gate Express/);
  });

  it('deletes a route and then its stop (204)', async () => {
    assert.equal((await admin.send('delete', `/api/routes/${routeId}`)).status, 204);
    assert.equal((await admin.send('delete', `/api/stops/${stopId}`)).status, 204);
    const after = await network();
    assert.ok(!after.routes.some((r) => r.id === routeId));
    assert.ok(!after.stops.some((s) => s.id === stopId));
  });

  it('will not delete a route a driver is on (409), and 404s an unknown one', async () => {
    assert.equal((await admin.send('delete', '/api/routes/scholars')).status, 409);
    assert.equal((await admin.send('delete', '/api/routes/nothing')).status, 404);
  });
});
