// What happens to a shuttle and its driver when the office changes the fleet or a role.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app, browser, startDb, stopDb } from './helpers.js';

before(startDb);
after(stopDb);

describe('Shuttles switched off by the office', () => {
  let admin;
  before(async () => { admin = await browser({ as: 'admin' }); });

  test('A switched-off shuttle leaves the live map at once', async () => {
    const { key } = (await admin.send('post', '/api/admin/vehicles/RR-3/key').expect(201)).body;
    await request(app()).post('/api/telemetry').set('Authorization', `Device ${key}`)
      .send({ vehicle: 'RR-3', route: 'ring', dir: 0, stopIndex: 2, progress: 0, moving: false, zones: Array(10).fill(0) }).expect(202);
    const onMap = async () => (await request(app()).get('/api/live')).body.vehicles.some((v) => v.id === 'RR-3');

    assert.equal(await onMap(), true);
    await admin.send('patch', '/api/admin/vehicles/RR-3', { active: false }).expect(200);
    assert.equal(await onMap(), false);
    await admin.send('patch', '/api/admin/vehicles/RR-3', { active: true }).expect(200);
  });

  test("Switching a shuttle off ends its driver's shift", async () => {
    const driver = await browser({ as: 'driver' });
    await driver.send('post', '/api/driver/shift', { vehicle: 'RR-4' }).expect(201);
    await admin.send('patch', '/api/admin/vehicles/RR-4', { active: false }).expect(200);

    assert.equal((await driver.get('/api/driver/me').expect(200)).body.shift, null);
    await driver.send('post', '/api/driver/status', { state: 'delayed' }).expect(403);
  });
});
