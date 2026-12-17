import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { seedDemo, seedNetwork, DEMO } from '../seed/seed.js';

let memory;

// Uses TEST_MONGODB_URI if set (a throwaway database), otherwise an in-memory MongoDB.
export async function startDb() {
  let uri = process.env.TEST_MONGODB_URI;
  if (!uri) {
    memory = await MongoMemoryServer.create();
    uri = memory.getUri('campus-shuttle-test');
  }
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await seedNetwork();
  await seedDemo();
  await mongoose.connection.syncIndexes();
}

export async function stopDb() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (memory) await memory.stop();
}

export const app = () => createApp();

// A "browser": keeps cookies and sends the CSRF token like the React app does.
export async function browser({ as } = {}) {
  const agent = request.agent(app());
  const me = await agent.get('/api/auth/me');
  agent.csrf = me.body.csrfToken;
  if (as) {
    const res = await agent.post('/api/auth/login').set('X-CSRF-Token', agent.csrf).send({ email: DEMO[as].email, password: DEMO[as].password });
    agent.csrf = res.body.csrfToken;
    agent.user = res.body.user;
  }
  agent.send = (method, url, body) => {
    const req = agent[method](url).set('X-CSRF-Token', agent.csrf);
    return body === undefined ? req : req.send(body);
  };
  return agent;
}

export async function signUp(name) {
  const agent = await browser();
  const res = await agent.send('post', '/api/auth/register', { name, email: `${name.toLowerCase()}-${Date.now()}@example.com`, password: 'password-123' });
  agent.csrf = res.body.csrfToken;
  agent.user = res.body.user;
  return agent;
}

export const validTrip = { label: 'Monday lab', from: 'hajveri', to: 'seecs', days: ['wed', 'mon'], mode: 'arrive', time: '08:00', early: 5, allowChanges: true };
