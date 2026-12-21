import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import request from 'supertest';
import { app, startDb, stopDb } from './helpers.js';
import { checkGeo, withGeo } from '../seed/geo-check.js';
import { syncGeo, syncLayout } from '../seed/seed.js';
import { Settings, Stop, Route } from '../src/models/Network.js';
import { Trip } from '../src/models/Trip.js';
import { Alert } from '../src/models/Alert.js';
import { User } from '../src/models/User.js';

const network = JSON.parse(fs.readFileSync(new URL('../seed/network.json', import.meta.url)));

// A synthetic layout for testing: the diagram stretched over a 2.2 km square near
// campus. It stands in for the real geo.json so these tests never depend on it.
function fixture() {
  const lng = (x) => 72.98 + (x / 1000) * 0.024;
  const lat = (y) => 33.655 - (y / 820) * 0.02;
  const point = ([x, y]) => [Number(lng(x).toFixed(6)), Number(lat(y).toFixed(6))];
  return {
    stops: Object.fromEntries(network.stops.map((s) => [s.id, point([s.x, s.y])])),
    routes: Object.fromEntries(network.routes.map((r) => [r.id, r.path.map((e) => (typeof e === 'string' ? e : point(e)))])),
  };
}

before(startDb);
after(stopDb);

describe('Street map geodata', () => {
  test('A complete, consistent layout passes the checks', () => {
    assert.deepEqual(checkGeo(network, fixture()), []);
  });

  test('Missing stops, positions off campus, wrong stop order and impossible speeds are caught', () => {
    const missing = fixture();
    delete missing.stops.seecs;
    assert.ok(checkGeo(network, missing).some((p) => p.startsWith('seecs: no position')));

    const far = fixture();
    far.stops.seecs = [74.3, 31.5]; // Lahore
    assert.ok(checkGeo(network, far).some((p) => p.includes('off campus')));

    const shuffled = fixture();
    const ring = shuffled.routes.ring;
    const a = ring.findIndex((e) => typeof e === 'string');
    const b = ring.findIndex((e, i) => i > a && typeof e === 'string');
    [ring[a], ring[b]] = [ring[b], ring[a]];
    assert.ok(checkGeo(network, shuffled).some((p) => p.includes('different order')));

    const stretched = fixture();
    const first = network.routes[0].stops[1][0];
    stretched.stops[first] = [72.99, 33.6201]; // drags one stop several km away
    assert.ok(checkGeo(network, stretched).some((p) => p.includes('km/h')));
  });

  test('withGeo adds coordinates without touching the diagram data', () => {
    const merged = withGeo(network, fixture());
    const seecs = merged.stops.find((s) => s.id === 'seecs');
    const original = network.stops.find((s) => s.id === 'seecs');
    assert.equal(seecs.x, original.x);
    assert.ok(Number.isFinite(seecs.lng) && Number.isFinite(seecs.lat));
    assert.ok(merged.routes.every((r) => Array.isArray(r.geoPath)));
  });

  test('The real campus geodata in seed/geo.json passes the checks', () => {
    const real = JSON.parse(fs.readFileSync(new URL('../seed/geo.json', import.meta.url)));
    assert.deepEqual(checkGeo(network, real), []);
  });

  test('Bad geodata is refused at startup and what was stored stays as it was', async () => {
    const before = (await request(app()).get('/api/network').expect(200)).body;
    const bad = fixture();
    bad.stops.seecs = [0, 0];
    const result = await syncGeo(bad);
    assert.equal(result.updated, false);
    const res = await request(app()).get('/api/network').expect(200);
    assert.deepEqual(res.body.routes.map((r) => r.geoPath), before.routes.map((r) => r.geoPath));
    assert.deepEqual(res.body.stops.find((s) => s.id === 'seecs').lng, before.stops.find((s) => s.id === 'seecs').lng);
  });

  test('Good geodata reaches GET /api/network', async () => {
    const result = await syncGeo(fixture());
    assert.equal(result.updated, true);
    const res = await request(app()).get('/api/network').expect(200);
    assert.ok(res.body.stops.every((s) => Number.isFinite(s.lng) && Number.isFinite(s.lat)));
    const ring = res.body.routes.find((r) => r.id === 'ring');
    assert.ok(ring.geoPath.length >= ring.stops.length);
    assert.ok(ring.geoPath.every((e) => typeof e === 'string' || (Array.isArray(e) && e.length === 2)));
  });

  test('An older database is moved to the new layout once, keeping riders\' trips and alerts', async () => {
    // Put back what the old layout had: a Concordia 2 stop, a trip and an alert that use it.
    await Stop.create({ _id: 'conc2', name: 'Concordia 2', kind: 'facility', x: 246, y: 405, label: 'ne' });
    await Settings.updateOne({ _id: 'planner' }, { $set: { layoutVersion: 1 } });
    const user = await User.findOne();
    const trip = await Trip.create({ user: user._id, label: 'Old trip', from: 'conc2', to: 'hajveri', days: ['mon'], mode: 'arrive', time: '08:30', early: 5 });
    const alert = await Alert.create({ title: 'Old alert', severity: 'info', stops: ['conc2'], message: 'Uses the old stop.', startsAt: new Date(), createdBy: user._id });

    assert.equal((await syncLayout()).updated, true);
    assert.equal(await Stop.exists({ _id: 'conc2' }), null);
    assert.equal((await Trip.findById(trip._id)).from, 'seecs');
    assert.deepEqual((await Alert.findById(alert._id)).stops, ['seecs']);
    const ring = await Route.findById('ring').lean();
    assert.ok(ring.stops.every((s) => s.stop !== 'conc2'));
    assert.equal((await Settings.findById('planner').lean()).layoutVersion, network.settings.layoutVersion);
    assert.equal((await syncLayout()).updated, false); // runs only once
  });

  test('The security policy allows only the map host beyond this site', async () => {
    const res = await request(app()).get('/api/health').expect(200);
    const csp = res.headers['content-security-policy'];
    assert.match(csp, /connect-src 'self' https:\/\/tiles\.openfreemap\.org/);
    assert.match(csp, /worker-src 'self' blob:/);
    assert.doesNotMatch(csp, /\*/);
  });
});
