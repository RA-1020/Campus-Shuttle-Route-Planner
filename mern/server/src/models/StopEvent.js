import mongoose from 'mongoose';

// What the seat sensors saw at one stop: riders on arrival, who got off, who got on.
// This is the training data for the seat model and the source of the seat history.
const stopEventSchema = new mongoose.Schema({
  _id: String, // vehicle:date:run:stopIndex, so a repeated event is ignored
  vehicle: { type: String, ref: 'Vehicle', required: true },
  route: { type: String, ref: 'Route', required: true },
  dir: { type: Number, enum: [0, 1], required: true },
  stopIndex: { type: Number, min: 0, required: true },
  stop: { type: String, ref: 'Stop', required: true },
  dayKey: { type: String, enum: ['weekday', 'friday'], required: true },
  minutes: { type: Number, min: 0, max: 1440, required: true },
  seats: { type: Number, min: 1, required: true },
  arrived: { type: Number, min: 0, required: true },
  alighted: { type: Number, min: 0, required: true },
  boarded: { type: Number, min: 0, required: true },
  departed: { type: Number, min: 0, required: true },
  delay: { type: Number, default: 0 },
  at: { type: Date, required: true },
}, { versionKey: false });

stopEventSchema.index({ at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });
stopEventSchema.index({ route: 1, at: -1 });

export const StopEvent = mongoose.model('StopEvent', stopEventSchema);
