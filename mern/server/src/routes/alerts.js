import { Router } from 'express';
import { z } from 'zod';
import { Alert } from '../models/Alert.js';
import { Route, Stop } from '../models/Network.js';
import { ALERT_SEVERITIES } from '../models/enums.js';
import { asyncRoute, badRequest, conflict, invalid, notFound } from '../lib/errors.js';
import { isObjectId, parse } from '../lib/validate.js';
import { requireRole } from '../middleware/auth.js';
import { refreshNetwork } from '../live/network.js';

const router = Router();

const date = z.coerce.date({ error: 'Use a valid date and time.' });

export const alertSchema = z.object({
  title: z.string({ error: 'Give the alert a title.' }).trim().min(1, 'Give the alert a title.').max(80, 'Keep the title to 80 characters.'),
  message: z.string().trim().max(400, 'Keep the message to 400 characters.').default(''),
  severity: z.enum(ALERT_SEVERITIES, { error: 'Choose info, delay or closure.' }),
  routes: z.array(z.string()).max(10).default([]),
  stops: z.array(z.string()).max(30).default([]),
  startsAt: date.optional(),
  endsAt: date.nullable().optional(),
}).refine((a) => a.routes.length > 0 || a.stops.length > 0, { message: 'Pick at least one route or stop.', path: ['routes'] })
  .refine((a) => !a.endsAt || !a.startsAt || a.endsAt > a.startsAt, { message: 'The end must be after the start.', path: ['endsAt'] });

export async function checkRefs(data) {
  const fields = {};
  if (data.routes.length && (await Route.countDocuments({ _id: { $in: data.routes } })) !== new Set(data.routes).size) {
    fields.routes = 'One of those routes does not exist.';
  }
  if (data.stops.length && (await Stop.countDocuments({ _id: { $in: data.stops } })) !== new Set(data.stops).size) {
    fields.stops = 'One of those stops does not exist.';
  }
  if (Object.keys(fields).length) throw invalid(fields);
}

async function findAlert(id) {
  if (!isObjectId(id)) throw badRequest('That alert id is not valid.');
  const alert = await Alert.findById(id);
  if (!alert) throw notFound('That alert does not exist.');
  return alert;
}

// GET /api/alerts?status=current|active|upcoming|ended|all (default current).
router.get('/', asyncRoute(async (req, res) => {
  const now = new Date();
  const status = req.query.status || 'current';
  const filters = {
    active: { startsAt: { $lte: now }, $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
    upcoming: { startsAt: { $gt: now } },
    ended: { endsAt: { $lte: now } },
    current: { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
    all: {},
  };
  if (!filters[status]) throw badRequest('status must be current, active, upcoming, ended or all.');
  const rank = { closure: 0, delay: 1, info: 2 };
  const alerts = await Alert.find({ ...filters[status], review: 'published' }).sort({ startsAt: -1 }).limit(100);
  alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
  res.json({ alerts: alerts.map((a) => a.toPublic(now)) });
}));

router.get('/:id', asyncRoute(async (req, res) => {
  const alert = await findAlert(req.params.id);
  if (alert.review !== 'published' && req.user?.role !== 'admin') throw notFound('That alert does not exist.');
  res.json({ alert: alert.toPublic() });
}));

// Closures change planning, so the live system reloads the network after any change.
const changed = () => refreshNetwork().catch(() => {});

router.post('/', requireRole('admin'), asyncRoute(async (req, res) => {
  const data = parse(alertSchema, req.body);
  await checkRefs(data);
  const alert = await Alert.create({ ...data, createdBy: req.user._id });
  await changed();
  res.status(201).location(`/api/alerts/${alert.id}`).json({ alert: alert.toPublic() });
}));

router.put('/:id', requireRole('admin'), asyncRoute(async (req, res) => {
  const alert = await findAlert(req.params.id);
  const data = parse(alertSchema, req.body);
  await checkRefs(data);
  alert.set({ ...data, endsAt: data.endsAt ?? null });
  await alert.save();
  await changed();
  res.json({ alert: alert.toPublic() });
}));

router.delete('/:id', requireRole('admin'), asyncRoute(async (req, res) => {
  const alert = await findAlert(req.params.id);
  await alert.deleteOne();
  await changed();
  res.status(204).end();
}));

// A driver's proposal goes public only when an admin approves it.
async function review(req, res, decision) {
  const alert = await findAlert(req.params.id);
  if (alert.review !== 'pending') throw conflict('That alert has already been reviewed.');
  if (decision === 'published' && alert.endsAt && alert.endsAt <= new Date()) {
    throw conflict('That alert has already ended. Reject it, or post a new one.');
  }
  alert.review = decision;
  alert.reviewedBy = req.user._id;
  alert.reviewedAt = new Date();
  if (decision === 'published' && alert.startsAt < alert.reviewedAt) alert.startsAt = alert.reviewedAt;

  await alert.save();
  await changed();
  res.json({ alert: alert.toPublic() });
}

router.post('/:id/approve', requireRole('admin'), asyncRoute((req, res) => review(req, res, 'published')));
router.post('/:id/reject', requireRole('admin'), asyncRoute((req, res) => review(req, res, 'rejected')));

export default router;
