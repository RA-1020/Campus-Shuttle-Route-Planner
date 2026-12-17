import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLES } from './enums.js';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 40 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120,
    match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.'] },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, default: 'student' },
}, { timestamps: true });

userSchema.methods.setPassword = async function (password) {
  this.passwordHash = await bcrypt.hash(password, 12);
};

userSchema.methods.checkPassword = function (password) {
  return bcrypt.compare(password, this.passwordHash);
};

userSchema.methods.toPublic = function () {
  return { id: this.id, name: this.name, email: this.email, role: this.role };
};

export const User = mongoose.model('User', userSchema);
