import mongoose from 'mongoose';
import { STOP_KINDS, TIME_RE } from './enums.js';

const { Schema } = mongoose;
const time = { type: String, required: true, match: [TIME_RE, 'Use a time such as 08:00.'] };

// Stops keep their readable ids ("hajveri") as _id, as in the SQL version.
const stopSchema = new Schema({
  _id: { type: String, match: /^[a-z0-9-]+$/ },
  name: { type: String, required: true, unique: true, trim: true },
  kind: { type: String, enum: STOP_KINDS, required: true },
  x: { type: Number, required: true, min: 0, max: 1000 },
  y: { type: Number, required: true, min: 0, max: 820 },
  // Real position for the street map (optional: the diagram works without it).
  lng: { type: Number, min: -180, max: 180 },
  lat: { type: Number, min: -90, max: 90 },
  label: { type: String, required: true },
  mapName: String,
  extraLabel: { text: String, side: String },
  custom: Boolean, // added or edited by an admin
}, { versionKey: false });

// route_stops and route_path from the SQL schema are embedded arrays here.
const routeSchema = new Schema({
  _id: { type: String, match: /^[a-z0-9-]+$/ },
  name: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
  color: { type: String, required: true, match: /^#[0-9a-f]{6}$/i },
  loop: { type: Boolean, default: false },
  lapMinutes: { type: Number, min: 1 },
  shuttles: { type: Number, required: true, min: 1, max: 30 },
  peakShuttles: { type: Number, required: true, min: 1, max: 40,
    validate: { validator(v) { return v >= this.shuttles; }, message: 'Peak shuttles must be at least the normal number.' } },
  seats: { type: Number, required: true, min: 1, max: 60 },
  sortOrder: { type: Number, default: 0 },
  custom: Boolean, // added or edited by an admin
  stops: { type: [{ _id: false, stop: { type: String, ref: 'Stop', required: true }, minutes: { type: Number, min: 0, required: true } }],
    validate: [(v) => v.length >= 2, 'A route needs at least two stops.'] },
  path: [{ _id: false, stop: { type: String, ref: 'Stop' }, x: Number, y: Number }],
  // The same route along the real roads: stops and [lng, lat] road points.
  geoPath: [{ _id: false, stop: { type: String, ref: 'Stop' }, lng: { type: Number, min: -180, max: 180 }, lat: { type: Number, min: -90, max: 90 } }],
}, { versionKey: false, timestamps: true });

// service_windows are embedded in each service day.
const serviceDaySchema = new Schema({
  _id: { type: String, enum: ['weekday', 'friday'] },
  label: { type: String, required: true },
  first: time,
  last: time,
  windows: [{ _id: false, kind: { type: String, enum: ['peak', 'pause'], required: true },
    starts: time, ends: time, flow: { type: String, enum: ['class', 'hostel'] } }],
}, { versionKey: false });

const settingsSchema = new Schema({
  _id: { type: String, default: 'planner' },
  transferMinutes: Number, maxWaitMinutes: Number, layoverMinutes: Number,
  walkMinutesPerUnit: Number, lookBackMinutes: Number, maxOptions: Number,
  serviceStart: String, serviceEnd: String,
  // Which edition of seed/network.json the stored stops and routes follow (see syncLayout).
  layoutVersion: Number,
}, { versionKey: false });

export const Stop = mongoose.model('Stop', stopSchema);
export const Route = mongoose.model('Route', routeSchema);
export const ServiceDay = mongoose.model('ServiceDay', serviceDaySchema);
export const Settings = mongoose.model('Settings', settingsSchema);
