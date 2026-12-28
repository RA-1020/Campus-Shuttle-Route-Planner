import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { loadUser, requireCsrf, requireJson } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import authRoutes from './routes/auth.js';
import networkRoutes from './routes/network.js';
import tripRoutes from './routes/trips.js';
import alertRoutes from './routes/alerts.js';
import telemetryRoutes from './routes/telemetry.js';
import liveRoutes from './routes/live.js';
import driverRoutes from './routes/driver.js';
import adminRoutes from './routes/admin.js';
import manageRoutes from './routes/manage.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, '../../client/dist');

const MAP_HOSTS = ['https://tiles.openfreemap.org'];

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // The street map draws in a web worker (blob:) and loads styles, tiles,
        // fonts and icons from OpenFreeMap. Nothing else is allowed out.
        imgSrc: ["'self'", 'data:', 'blob:', ...MAP_HOSTS],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        workerSrc: ["'self'", 'blob:'],
        childSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", ...MAP_HOSTS],
        frameAncestors: ["'none'"],
      },
    },
  }));
  app.use(express.json({ limit: '20kb' }));
  app.use(cookieParser());

  // Sensor boxes sign requests with a device key instead of a session cookie,
  // so telemetry is checked before (and without) the cookie and CSRF layer.
  const devices = express.Router();
  devices.use(requireJson, telemetryRoutes);

  const api = express.Router();
  api.use(loadUser, requireJson, requireCsrf);
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use('/auth', authRoutes);
  api.use('/', networkRoutes);
  api.use('/', manageRoutes);
  api.use('/trips', tripRoutes);
  api.use('/alerts', alertRoutes);
  api.use('/', liveRoutes);
  api.use('/driver', driverRoutes);
  api.use('/admin', adminRoutes);
  api.use(notFoundHandler);
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, devices, api);

  // In production the built React app is served from the same origin.
  if (fs.existsSync(clientDist)) {
    // Built files carry a hash in their name, so browsers can keep them for good. The page and the
    // service worker are checked every time, so a new version shows up straight away.
    app.use('/assets', express.static(path.join(clientDist, 'assets'), { index: false, immutable: true, maxAge: '365d' }), notFoundHandler);
    app.use(express.static(clientDist, { index: false, maxAge: '1h', setHeaders: (res, file) => { if (file.endsWith('sw.js')) res.set('Cache-Control', 'no-cache'); } }));
    app.get('*', (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(clientDist, 'index.html'), { cacheControl: false }));
  }

  app.use(errorHandler);
  return app;
}
