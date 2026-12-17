import mongoose from 'mongoose';
import crypto from 'node:crypto';
import { DRIVER_STATES } from './enums.js';

// One shuttle. Its sensor box signs in with a device key (only the hash is stored),
// separate from whichever driver is on shift.
const benchSchema = new mongoose.Schema({
  label: { type: String, required: true },
  zones: { type: Number, required: true, min: 1, max: 8 },
}, { _id: false });

const vehicleSchema = new mongoose.Schema({
  _id: { type: String, match: [/^[A-Z]{2}-\d{1,2}$/, 'Use a code like RR-1.'] },
  route: { type: String, ref: 'Route', required: true },
  benches: { type: [benchSchema], validate: { validator: (b) => b.length > 0, message: 'A shuttle needs at least one bench.' } },
  active: { type: Boolean, default: true },
  keyHash: { type: String, select: false },
  keyHint: String,
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  status: {
    state: { type: String, enum: DRIVER_STATES, default: 'ok' },
    note: { type: String, maxlength: 140, default: '' },
    since: Date,
    until: Date,
  },
  lastSeen: Date,
}, { timestamps: true, versionKey: false });

vehicleSchema.virtual('seats').get(function () {
  return this.benches.reduce((sum, b) => sum + b.zones, 0);
});

export const hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');

// Makes a new device key; returns it once, stores only the hash.
vehicleSchema.methods.issueKey = function () {
  const key = `dev_${crypto.randomBytes(24).toString('base64url')}`;
  this.keyHash = hashKey(key);
  this.keyHint = key.slice(-4);
  return key;
};

vehicleSchema.methods.toPublic = function () {
  const status = this.status?.until && this.status.until < new Date() ? { state: 'ok', note: '' } : this.status;
  return {
    id: this._id, route: this.route, benches: this.benches, seats: this.seats, active: this.active,
    keyHint: this.keyHint || null, driver: this.driver, status: { state: status?.state || 'ok', note: status?.note || '', until: status?.until || null },
    lastSeen: this.lastSeen || null,
  };
};

export const Vehicle = mongoose.model('Vehicle', vehicleSchema);
