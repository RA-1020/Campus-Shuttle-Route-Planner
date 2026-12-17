import mongoose from 'mongoose';

// A driver's time on one shuttle.
const shiftSchema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  vehicle: { type: String, ref: 'Vehicle', required: true },
  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date, default: null },
}, { versionKey: false });

shiftSchema.index({ vehicle: 1, endedAt: 1 });

export const Shift = mongoose.model('Shift', shiftSchema);
