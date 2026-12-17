import mongoose from 'mongoose';
import { TIME_RE, WEEKDAYS } from './enums.js';

// saved_trips and trip_days from the SQL schema: days are an embedded array.
const tripSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  label: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
  from: { type: String, ref: 'Stop', required: true },
  to: { type: String, ref: 'Stop', required: true,
    validate: { validator(v) { return v !== this.from; }, message: 'Choose a destination different from where you start.' } },
  days: { type: [{ type: String, enum: WEEKDAYS }],
    validate: [(v) => v.length >= 1 && new Set(v).size === v.length, 'Pick at least one day, each once.'] },
  mode: { type: String, enum: ['arrive', 'depart'], required: true },
  time: { type: String, required: true, match: [TIME_RE, 'Use a time such as 08:00.'] },
  early: { type: Number, min: 0, max: 30, default: 5 },
  allowChanges: { type: Boolean, default: true },
}, { timestamps: true, versionKey: false });

tripSchema.methods.toPublic = function () {
  const { _id, user, ...rest } = this.toObject();
  return { id: String(_id), ...rest };
};

export const Trip = mongoose.model('Trip', tripSchema);
