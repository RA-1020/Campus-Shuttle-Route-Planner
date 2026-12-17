import mongoose from 'mongoose';
import { ALERT_REVIEW, ALERT_SEVERITIES, ALERT_SOURCES } from './enums.js';

// Service alerts: closures, delays and notices. The office publishes them directly;
// drivers propose them and an admin approves or rejects.
const alertSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 80 },
  message: { type: String, trim: true, maxlength: 400, default: '' },
  severity: { type: String, enum: ALERT_SEVERITIES, required: true },
  routes: [{ type: String, ref: 'Route' }],
  stops: [{ type: String, ref: 'Stop' }],
  startsAt: { type: Date, required: true, default: Date.now },
  endsAt: { type: Date, validate: { validator(v) { return !v || v > this.startsAt; }, message: 'The end must be after the start.' } },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  source: { type: String, enum: ALERT_SOURCES, default: 'office' },
  review: { type: String, enum: ALERT_REVIEW, default: 'published' },
  vehicle: { type: String, ref: 'Vehicle' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
}, { timestamps: true, versionKey: false });

alertSchema.index({ review: 1, startsAt: 1, endsAt: 1 });

alertSchema.methods.toPublic = function (now = new Date()) {
  const { _id, createdBy, reviewedBy, ...rest } = this.toObject();
  const status = this.startsAt > now ? 'upcoming' : this.endsAt && this.endsAt <= now ? 'ended' : 'active';
  return { id: String(_id), ...rest, status };
};

export const Alert = mongoose.model('Alert', alertSchema);
