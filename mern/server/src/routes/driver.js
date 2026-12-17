// Driver endpoints. A driver starts a shift on one shuttle, can set that shuttle's
// status (shown to riders at once, ends by itself), and can propose alerts that
// only go public once an admin approves them.
import { Router } from 'express';
import { z } from 'zod';
import { Vehicle } from '../models/Vehicle.js';
import { Shift } from '../models/Shift.js';
import { Alert } from '../models/Alert.js';
import { DRIVER_STATES } from '../models/enums.js';
import { asyncRoute, conflict, forbidden, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { requireRole } from '../middleware/auth.js';
import { broadcast, liveState, loadFleet } from '../live/hub.js';
import { alertSchema, checkRefs } from './alerts.js';

const router = Router();
router.use(requireRole('driver'));

const STATUS_MINUTES = 45;

async function currentShift(user) {
  return Shift.findOne({ driver: user._id, endedAt: null });
}

router.get('/vehicles', asyncRoute(async (req, res) => {
  const vehicles = await Vehicle.find({ active: true }).populate('driver', 'name').sort('_id');
  res.json({
    vehicles: vehicles.map((v) => ({ id: v._id, route: v.route, seats: v.seats, driver: v.driver?.name || null, mine: String(v.driver?._id) === req.user.id })),
  });
}));

router.get('/me', asyncRoute(async (req, res) => {
  const shift = await currentShift(req.user);
  if (!shift) return res.json({ shift: null });
  const vehicle = await Vehicle.findById(shift.vehicle);
  res.json({
    shift: { vehicle: shift.vehicle, startedAt: shift.startedAt },
    vehicle: vehicle?.toPublic() || null,
    live: liveState(shift.vehicle) || null,
  });
}));

const shiftSchema = z.object({ vehicle: z.string({ error: 'Choose a shuttle.' }).min(1, 'Choose a shuttle.') }).strict();

router.post('/shift', asyncRoute(async (req, res) => {
  const { vehicle: id } = parse(shiftSchema, req.body);
  const vehicle = await Vehicle.findById(id);
  if (!vehicle || !vehicle.active) throw notFound('That shuttle is not in the fleet.');
  if (vehicle.driver && String(vehicle.driver) !== req.user.id) throw conflict('Another driver is on that shuttle.');
  const previous = await currentShift(req.user);
  if (previous && previous.vehicle !== id) {
    previous.endedAt = new Date();
    await previous.save();
    await Vehicle.updateOne({ _id: previous.vehicle }, { driver: null });
  }
  const shift = previous?.vehicle === id ? previous : await Shift.create({ driver: req.user._id, vehicle: id });
  vehicle.driver = req.user._id;
  await vehicle.save();
  await loadFleet();
  res.status(201).json({ shift: { vehicle: shift.vehicle, startedAt: shift.startedAt } });
}));

router.delete('/shift', asyncRoute(async (req, res) => {
  const shift = await currentShift(req.user);
  if (shift) {
    shift.endedAt = new Date();
    await shift.save();
    await Vehicle.updateOne({ _id: shift.vehicle }, { driver: null });
    await loadFleet();
  }
  res.status(204).end();
}));

const statusSchema = z.object({
  state: z.enum(DRIVER_STATES, { error: 'Choose ok, delayed, breakdown or out-of-service.' }),
  note: z.string().trim().max(140, 'Keep the note to 140 characters.').default(''),
}).strict();

// Only while stopped: the screen locks when the shuttle moves.
router.post('/status', asyncRoute(async (req, res) => {
  const shift = await currentShift(req.user);
  if (!shift) throw forbidden('Start a shift on a shuttle first.');
  const data = parse(statusSchema, req.body);
  if (liveState(shift.vehicle)?.moving) throw conflict('Stop the shuttle before using the screen.');
  const now = new Date();
  const status = data.state === 'ok'
    ? { state: 'ok', note: '', since: now, until: null }
    : { state: data.state, note: data.note, since: now, until: new Date(now.getTime() + STATUS_MINUTES * 60_000) };
  await Vehicle.updateOne({ _id: shift.vehicle }, { status });
  await loadFleet();
  broadcast();
  res.json({ status });
}));

router.post('/proposals', asyncRoute(async (req, res) => {
  const shift = await currentShift(req.user);
  if (!shift) throw forbidden('Start a shift on a shuttle first.');
  const data = parse(alertSchema, req.body);
  await checkRefs(data);
  const alert = await Alert.create({ ...data, createdBy: req.user._id, source: 'driver', review: 'pending', vehicle: shift.vehicle });
  res.status(201).json({ alert: alert.toPublic() });
}));

export default router;
