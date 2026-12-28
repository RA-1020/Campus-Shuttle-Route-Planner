import mongoose from 'mongoose';

// A driver's time on one shuttle.
const shiftSchema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  vehicle: { type: String, ref: 'Vehicle', required: true },
  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date, default: null },
}, { versionKey: false });

shiftSchema.index({ vehicle: 1, endedAt: 1 });

// Ends the running shifts that match, e.g. { vehicle: 'RR-1' } or { driver: id }.
shiftSchema.statics.endAll = function (filter) {
  return this.updateMany({ ...filter, endedAt: null }, { endedAt: new Date() });
};

export const Shift = mongoose.model('Shift', shiftSchema);
