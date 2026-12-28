import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { createApp } from './app.js';
import { seedIfEmpty, syncGeo, syncLayout } from '../seed/seed.js';
import { startLive, stopLive } from './live/hub.js';

await connectDb(config.mongoUri);
await seedIfEmpty();
await syncLayout();
await syncGeo();
await startLive();
const server = createApp().listen(config.port, () => {
  console.log(`Campus Shuttle API on http://localhost:${config.port}`);
});

// The host sends SIGTERM before each deploy: save what the seat model has learned,
// close the live streams and finish open requests before leaving.
let stopping = false;
async function shutDown() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(1), 10_000).unref(); // do not hang on a stuck request
  const closed = new Promise((resolve) => { server.close(resolve); });
  await stopLive();
  await closed;
  await disconnectDb();
  process.exit(0);
}
process.on('SIGTERM', shutDown);
process.on('SIGINT', shutDown);
