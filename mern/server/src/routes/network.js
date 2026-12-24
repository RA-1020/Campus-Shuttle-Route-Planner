import { Router } from 'express';
import { z } from 'zod';
import { Route } from '../models/Network.js';
import { loadNetworkJson, refreshNetwork, routeToJson } from '../live/network.js';
import { loadFleet, resetRoute } from '../live/hub.js';
import { asyncRoute, invalid, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { requireRole } from '../middleware/auth.js';

const router = Router();

// GET /api/network: everything the planner needs, in the same shape as before.
router.get('/network', asyncRoute(async (_req, res) => {
  res.json(await loadNetworkJson());
}));

const fleetSchema = z.object({
  shuttles: z.number({ error: 'Use a whole number.' }).int('Use a whole number.').min(1, 'At least 1.').max(30, 'At most 30.').optional(),
  peakShuttles: z.number({ error: 'Use a whole number.' }).int('Use a whole number.').min(1, 'At least 1.').max(40, 'At most 40.').optional(),
  seats: z.number({ error: 'Use a whole number.' }).int('Use a whole number.').min(1, 'At least 1.').max(60, 'At most 60.').optional(),
}).strict({ error: 'Only shuttles, peakShuttles and seats can be changed.' });

// PATCH /api/routes/:id (admin): change a route's fleet; timetables follow.
router.patch('/routes/:id', requireRole('admin'), asyncRoute(async (req, res) => {
  const data = parse(fleetSchema, req.body);
  const route = await Route.findById(req.params.id);
  if (!route) throw notFound('That route does not exist.');
  route.set(data);
  if (route.peakShuttles < route.shuttles) {
    throw invalid({ peakShuttles: 'Peak shuttles must be at least the normal number.' });
  }
  await route.save();
  await refreshNetwork();
  await loadFleet();
  resetRoute(route._id);
  res.json({ route: routeToJson(route) });
}));

export default router;
