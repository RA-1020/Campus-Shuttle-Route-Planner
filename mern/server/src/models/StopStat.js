import mongoose from 'mongoose';

// The seat model's memory for one stop, direction, day type and half hour:
// the share of riders who get off there and how many get on.
const runningSchema = new mongoose.Schema({
  n: { type: Number, default: 0 },
  mean: { type: Number, default: 0 },
  m2: { type: Number, default: 0 },
}, { _id: false });

const stopStatSchema = new mongoose.Schema({
  _id: String, // route:dir:stopIndex:dayKey:slot
  alightShare: { type: runningSchema, default: () => ({}) },
  boarded: { type: runningSchema, default: () => ({}) },
}, { versionKey: false, timestamps: { createdAt: false, updatedAt: true } });

export const StopStat = mongoose.model('StopStat', stopStatSchema);
