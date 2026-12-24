import { Router } from 'express';
import { Stop } from '../models/Network.js';
import { StopEvent } from '../models/StopEvent.js';
import { asyncRoute, badRequest, notFound } from '../lib/errors.js';
import { arrivalsAt, modelInfo, snapshot, subscribe, runInfo } from '../live/hub.js';

const router = Router();

// GET /api/live: every shuttle on the road, with its seats as the sensors see them.
router.get('/live', (_req, res) => res.json(snapshot()));

// GET /api/live/stream: the same snapshot pushed every 5 seconds (server-sent events).
router.get('/live/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const leave = subscribe(res);
  req.on('close', leave);
});

// GET /api/live/stops/:id: the next shuttles at a stop with the chance of a seat.
router.get('/live/stops/:id', asyncRoute(async (req, res) => {
  if (!(await Stop.exists({ _id: req.params.id }))) throw notFound('That stop does not exist.');
  const limit = Math.min(12, Math.max(1, Number(req.query.limit) || 6));
  res.json(arrivalsAt(req.params.id, { limit }));
}));

// GET /api/live/runs/:id?stop=: the shuttle driving a timetable run today, and its arrival at a stop.
router.get('/live/runs/:id', (req, res) => {
  const info = runInfo(req.params.id, typeof req.query.stop === 'string' ? req.query.stop : '');
  if (!info) throw notFound('No shuttle runs that trip today.');
  res.json(info);
});

// GET /api/live/model: how accurate the seat model has been.
router.get('/live/model', (_req, res) => res.json({ model: modelInfo() }));

// GET /api/seats/summary?days=&route=: how full shuttles leave each stop, by route and hour.
router.get('/seats/summary', asyncRoute(async (req, res) => {
  const days = req.query.days === undefined ? 7 : Number(req.query.days);
  if (!Number.isInteger(days) || days < 1 || days > 30) throw badRequest('days must be a whole number from 1 to 30.');
  const match = { at: { $gte: new Date(Date.now() - days * 86_400_000) } };
  if (typeof req.query.route === 'string' && req.query.route) match.route = req.query.route;
  const load = { $divide: ['$departed', '$seats'] };
  const full = { $cond: [{ $gte: ['$departed', '$seats'] }, 1, 0] };
  const [routes, hours] = await Promise.all([
    StopEvent.aggregate([
      { $match: match },
      { $group: { _id: '$route', departures: { $sum: 1 }, load: { $avg: load }, full: { $sum: full }, riders: { $sum: '$boarded' } } },
    ]),
    StopEvent.aggregate([
      { $match: match },
      { $group: { _id: { route: '$route', hour: { $floor: { $divide: ['$minutes', 60] } } }, departures: { $sum: 1 }, load: { $avg: load }, full: { $sum: full } } },
      { $sort: { '_id.route': 1, '_id.hour': 1 } },
    ]),
  ]);
  const round = (x) => Math.round(x * 100) / 100;
  res.json({
    days,
    routes: routes.map((r) => ({ route: r._id, departures: r.departures, riders: r.riders, load: round(r.load), fullShare: round(r.full / r.departures) })),
    hours: hours.map((h) => ({ route: h._id.route, hour: h._id.hour, departures: h.departures, load: round(h.load), fullShare: round(h.full / h.departures) })),
  });
}));

export default router;
