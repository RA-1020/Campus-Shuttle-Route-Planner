import { Router } from 'express';
import { z } from 'zod';
import { Trip } from '../models/Trip.js';
import { Settings, Stop } from '../models/Network.js';
import { TIME_RE, WEEKDAYS } from '../models/enums.js';
import { asyncRoute, badRequest, conflict, forbidden, invalid, notFound } from '../lib/errors.js';
import { isObjectId, parse } from '../lib/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { formatTime, toMinutes } from '../../../shared/planner.js';

const router = Router();
router.use(requireAuth);

const MAX_TRIPS = 20;

const tripSchema = z.object({
  label: z.string({ error: 'Give the trip a name, such as “Monday lab”.' }).trim()
    .min(1, 'Give the trip a name, such as “Monday lab”.').max(60, 'Keep the name to 60 characters.')
    .regex(/^[^\x00-\x1F\x7F]*$/, 'The name contains characters that are not allowed.'),
  from: z.string({ error: 'Choose where you start.' }).min(1, 'Choose where you start.'),
  to: z.string({ error: 'Choose where you are going.' }).min(1, 'Choose where you are going.'),
  days: z.array(z.enum(WEEKDAYS, { error: 'Shuttles only run Monday to Friday.' }),
    { error: 'Pick at least one day.' })
    .min(1, 'Pick at least one day.').max(5)
    .transform((days) => WEEKDAYS.filter((d) => days.includes(d))),
  mode: z.enum(['arrive', 'depart'], { error: 'Choose “Arrive by” or “Leave after”.' }),
  time: z.string({ error: 'Enter a time such as 08:00.' }).regex(TIME_RE, 'Enter a time such as 08:00.'),
  early: z.number({ error: 'Use a whole number of minutes from 0 to 30.' }).int('Use a whole number of minutes from 0 to 30.')
    .min(0, 'Use a whole number of minutes from 0 to 30.').max(30, 'Use a whole number of minutes from 0 to 30.').default(5),
  allowChanges: z.boolean({ error: 'Allow changes must be true or false.' }).default(true),
});

// Rules that need the database: stops exist, start and end differ, time in range.
async function checkTrip(data) {
  const fields = {};
  const found = await Stop.find({ _id: { $in: [data.from, data.to] } }).select('_id').lean();
  const ids = new Set(found.map((s) => s._id));
  if (!ids.has(data.from)) fields.from = 'That stop does not exist.';
  if (!ids.has(data.to)) fields.to = 'That stop does not exist.';
  else if (data.from === data.to) fields.to = 'Choose a destination different from where you start.';
  const settings = await Settings.findById('planner').lean();
  if (settings && (data.time < settings.serviceStart || data.time > settings.serviceEnd)) {
    const [start, end] = [settings.serviceStart, settings.serviceEnd].map((t) => formatTime(toMinutes(t)));
    fields.time = `Pick a time between ${start} and ${end}.`;
  }
  if (Object.keys(fields).length) throw invalid(fields);
}

async function ownedTrip(req) {
  if (!isObjectId(req.params.id)) throw badRequest('That trip id is not valid.');
  const trip = await Trip.findById(req.params.id);
  if (!trip) throw notFound('That trip does not exist. It may have been deleted.');
  if (String(trip.user) !== req.user.id) throw forbidden('You can only view or change your own trips.');
  return trip;
}

// GET /api/trips?q=lab&day=mon: my trips, with optional search and day filter.
router.get('/', asyncRoute(async (req, res) => {
  const filter = { user: req.user._id };
  const { q, day } = req.query;
  if (day !== undefined) {
    if (!WEEKDAYS.includes(day)) throw badRequest('day must be one of mon, tue, wed, thu, fri.');
    filter.days = day;
  }
  if (typeof q === 'string' && q.trim()) {
    const safe = q.trim().slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stops = await Stop.find({ name: new RegExp(safe, 'i') }).select('_id').lean();
    const stopIds = stops.map((s) => s._id);
    filter.$or = [{ label: new RegExp(safe, 'i') }, { from: { $in: stopIds } }, { to: { $in: stopIds } }];
  }
  const trips = await Trip.find(filter).sort({ time: 1, createdAt: 1 });
  res.json({ trips: trips.map((t) => t.toPublic()) });
}));

router.get('/:id', asyncRoute(async (req, res) => {
  res.json({ trip: (await ownedTrip(req)).toPublic() });
}));

router.post('/', asyncRoute(async (req, res) => {
  const data = parse(tripSchema, req.body);
  await checkTrip(data);
  if ((await Trip.countDocuments({ user: req.user._id })) >= MAX_TRIPS) {
    throw conflict(`You can save up to ${MAX_TRIPS} trips. Delete one to add another.`);
  }
  const trip = await Trip.create({ ...data, user: req.user._id });
  res.status(201).location(`/api/trips/${trip.id}`).json({ trip: trip.toPublic() });
}));

router.put('/:id', asyncRoute(async (req, res) => {
  const trip = await ownedTrip(req);
  const data = parse(tripSchema, req.body);
  await checkTrip(data);
  trip.set(data);
  await trip.save();
  res.json({ trip: trip.toPublic() });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const trip = await ownedTrip(req);
  await trip.deleteOne();
  res.status(204).end();
}));

export default router;
