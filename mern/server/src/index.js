import { config } from './config.js';
import { connectDb } from './db.js';
import { createApp } from './app.js';
import { seedIfEmpty, syncGeo, syncLayout } from '../seed/seed.js';
import { startLive } from './live/hub.js';

await connectDb(config.mongoUri);
await seedIfEmpty();
await syncLayout();
await syncGeo();
await startLive();
createApp().listen(config.port, () => {
  console.log(`Campus Shuttle API on http://localhost:${config.port}`);
});
