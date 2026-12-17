// POST /api/telemetry: readings from a shuttle's sensor box.
// Signed with the shuttle's device key, not a user session, so it sits outside
// the cookie and CSRF checks. A key can only report for its own shuttle.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { Vehicle, hashKey } from '../models/Vehicle.js';
import { asyncRoute, forbidden, invalid, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { fleetVehicle, ingest } from '../live/hub.js';
import { directionsOf, runLength } from '../live/schedule.js';

const router = Router();
const count = (label) => z.number({ error: `${label} must be a number.` }).int(`${label} must be a whole number.`).min(0, `${label} cannot be negative.`);

const readingSchema = z.object({
  vehicle: z.string({ error: 'Say which shuttle this is.' }),
  route: z.string({ error: 'Say which route the shuttle is on.' }),
  dir: z.union([z.literal(0), z.literal(1)], { error: 'dir must be 0 or 1.' }),
  stopIndex: count('stopIndex'),
  progress: z.number({ error: 'progress must be a number.' }).min(0).max(1),
  moving: z.boolean({ error: 'moving must be true or false.' }),
  zones: z.array(z.union([z.literal(0), z.literal(1)]), { error: 'zones must be a list of 0 and 1.' }).min(1).max(60),
  loadKg: z.number().min(0).max(3000).optional(),
  event: z.object({
    stopIndex: count('event.stopIndex'),
    arrived: count('arrived'),
    alighted: count('alighted'),
    boarded: count('boarded'),
    departed: count('departed'),
  }).strict().optional(),
}).strict();

const limiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req.get('authorization') || req.ip).slice(-16),
  handler: (_req, res) => res.status(429).json({ error: 'Too many readings. Send at most two a second.' }),
});

const keys = new Map(); // key hash -> { vehicle, until }

async function deviceFor(req) {
  const header = req.get('authorization') || '';
  const match = header.match(/^Device\s+(\S+)$/);
  if (!match) throw unauthorized('Send the device key as "Authorization: Device <key>".');
  const hash = hashKey(match[1]);
  const cached = keys.get(hash);
  if (cached && cached.until > Date.now()) return cached.vehicle;
  const vehicle = await Vehicle.findOne({ keyHash: hash }).select('_id active');
  if (!vehicle) throw unauthorized('That device key is not valid.');
  if (!vehicle.active) throw forbidden('That shuttle is switched off in the fleet.');
  keys.set(hash, { vehicle: vehicle._id, until: Date.now() + 60_000 });
  return vehicle._id;
}

export const forgetKeys = () => keys.clear();

router.post('/telemetry', limiter, asyncRoute(async (req, res) => {
  const deviceVehicle = await deviceFor(req);
  const reading = parse(readingSchema, req.body);
  if (reading.vehicle !== deviceVehicle) throw forbidden('This device key belongs to a different shuttle.');
  const vehicle = fleetVehicle(deviceVehicle);
  if (!vehicle) throw forbidden('That shuttle is not in service.');

  const fields = {};
  if (reading.route !== vehicle.route) fields.route = `${vehicle.id} runs on ${vehicle.route}.`;
  if (reading.zones.length !== vehicle.seats) fields.zones = `${vehicle.id} has ${vehicle.seats} seat zones.`;
  const dir = directionsOf(vehicle.route)[reading.dir];
  const length = dir ? runLength(dir) : 0;
  if (reading.stopIndex >= length) fields.stopIndex = `This direction has ${length} stops.`;
  const e = reading.event;
  if (e) {
    if (e.stopIndex >= length) fields['event.stopIndex'] = `This direction has ${length} stops.`;
    if (e.alighted > e.arrived) fields['event.alighted'] = 'More riders got off than were on board.';
    if (e.departed !== e.arrived - e.alighted + e.boarded) fields['event.departed'] = 'departed must equal arrived - alighted + boarded.';
    if (e.departed > vehicle.seats) fields['event.departed'] = `${vehicle.id} only has ${vehicle.seats} seats.`;
  }
  if (Object.keys(fields).length) throw invalid(fields);

  const result = await ingest(deviceVehicle, reading);
  res.status(202).json({ accepted: true, occupied: result.state.occupied, delay: result.state.delay, check: result.state.check });
}));

export default router;
