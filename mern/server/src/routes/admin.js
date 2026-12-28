import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { Trip } from '../models/Trip.js';
import { Alert } from '../models/Alert.js';
import { Vehicle } from '../models/Vehicle.js';
import { Shift } from '../models/Shift.js';
import { StopEvent } from '../models/StopEvent.js';
import { forgetKeys } from './telemetry.js';
import { loadFleet, modelInfo, snapshot } from '../live/hub.js';
import { ROLES } from '../models/enums.js';
import { asyncRoute, badRequest, forbidden, notFound } from '../lib/errors.js';
import { isObjectId, parse } from '../lib/validate.js';
import { requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireRole('admin'));

// GET /api/admin/overview: summary numbers for the dashboard.
router.get('/overview', asyncRoute(async (_req, res) => {
  const now = new Date();
  const dayAgo = new Date(now - 86_400_000);
  const [roles, trips, stopsToday, activeAlerts, pending, origins, destinations, byDay] = await Promise.all([
    User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }]),
    Trip.countDocuments(),
    StopEvent.countDocuments({ at: { $gte: dayAgo } }),
    Alert.countDocuments({ review: 'published', startsAt: { $lte: now }, $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }),
    Alert.countDocuments({ review: 'pending' }),
    Trip.aggregate([{ $group: { _id: '$from', trips: { $sum: 1 } } }, { $sort: { trips: -1 } }, { $limit: 5 }]),
    Trip.aggregate([{ $group: { _id: '$to', trips: { $sum: 1 } } }, { $sort: { trips: -1 } }, { $limit: 5 }]),
    Trip.aggregate([{ $unwind: '$days' }, { $group: { _id: '$days', trips: { $sum: 1 } } }]),
  ]);
  const users = Object.fromEntries(ROLES.map((r) => [r, roles.find((x) => x._id === r)?.n || 0]));
  res.json({
    users, trips, stopsToday, activeAlerts, pending,
    onTheRoad: snapshot().vehicles.filter((v) => !v.stale).length,
    model: modelInfo(),
    topOrigins: origins.map((o) => ({ stop: o._id, trips: o.trips })),
    topDestinations: destinations.map((o) => ({ stop: o._id, trips: o.trips })),
    tripsByDay: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, byDay.find((x) => x._id === d)?.trips || 0])),
  });
}));

// GET /api/admin/users?q=: accounts with their number of saved trips.
router.get('/users', asyncRoute(async (req, res) => {
  const filter = {};
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    const safe = req.query.q.trim().slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ name: new RegExp(safe, 'i') }, { email: new RegExp(safe, 'i') }];
  }
  const users = await User.find(filter).sort({ createdAt: -1 }).limit(100);
  const counts = await Trip.aggregate([{ $match: { user: { $in: users.map((u) => u._id) } } }, { $group: { _id: '$user', n: { $sum: 1 } } }]);
  res.json({
    users: users.map((u) => ({ ...u.toPublic(), trips: counts.find((c) => String(c._id) === u.id)?.n || 0, createdAt: u.createdAt })),
  });
}));

const roleSchema = z.object({ role: z.enum(ROLES, { error: 'Role must be student, driver or admin.' }) });

// PATCH /api/admin/users/:id: change someone's role (not your own).
router.patch('/users/:id', asyncRoute(async (req, res) => {
  if (!isObjectId(req.params.id)) throw badRequest('That user id is not valid.');
  const { role } = parse(roleSchema, req.body);
  if (req.params.id === req.user.id) throw forbidden('You cannot change your own role.');
  const user = await User.findById(req.params.id);
  if (!user) throw notFound('That user does not exist.');
  user.role = role;
  await user.save();
  if (role !== 'driver') {
    await Vehicle.updateMany({ driver: user._id }, { driver: null });
    await Shift.endAll({ driver: user._id });
    await loadFleet();
  }
  res.json({ user: user.toPublic() });
}));

// GET /api/admin/approvals: alerts drivers have proposed, waiting for review.
router.get('/approvals', asyncRoute(async (_req, res) => {
  const alerts = await Alert.find({ review: 'pending' }).populate('createdBy', 'name').sort({ createdAt: 1 });
  res.json({ alerts: alerts.map((a) => ({ ...a.toPublic(), proposedBy: a.createdBy?.name || null })) });
}));

// GET /api/admin/vehicles: the fleet with each shuttle's sensor status.
router.get('/vehicles', asyncRoute(async (_req, res) => {
  const live = new Map(snapshot().vehicles.map((v) => [v.id, v]));
  const vehicles = await Vehicle.find().populate('driver', 'name').sort('_id');
  res.json({
    vehicles: vehicles.map((v) => {
      const l = live.get(v._id);
      return { ...v.toPublic(), driver: v.driver?.name || null, online: Boolean(l && !l.stale), occupied: l?.occupied ?? null, delay: l?.delay ?? null };
    }),
  });
}));

const vehicleSchema = z.object({ active: z.boolean({ error: 'active must be true or false.' }) }).strict({ error: 'Only active can be changed.' });

router.patch('/vehicles/:id', asyncRoute(async (req, res) => {
  const { active } = parse(vehicleSchema, req.body);
  const vehicle = await Vehicle.findById(req.params.id);
  if (!vehicle) throw notFound('That shuttle does not exist.');
  vehicle.active = active;
  if (!active) vehicle.driver = null;
  await vehicle.save();
  if (!active) await Shift.endAll({ vehicle: vehicle._id });
  forgetKeys();
  await loadFleet();
  res.json({ vehicle: vehicle.toPublic() });
}));

// POST /api/admin/vehicles/:id/key: a new device key. Shown once; the old one stops working.
router.post('/vehicles/:id/key', asyncRoute(async (req, res) => {
  const vehicle = await Vehicle.findById(req.params.id);
  if (!vehicle) throw notFound('That shuttle does not exist.');
  const key = vehicle.issueKey();
  await vehicle.save();
  forgetKeys();
  res.status(201).json({ vehicle: vehicle._id, key, keyHint: vehicle.keyHint });
}));

export default router;
