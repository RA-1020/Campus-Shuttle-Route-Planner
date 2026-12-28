import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { User } from '../models/User.js';
import { asyncRoute, conflict, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { csrfToken, endSession, startSession } from '../middleware/auth.js';

const router = Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT) || 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Wait a few minutes and try again.' },
});

const email = z.string({ error: 'Enter your email address.' }).trim().toLowerCase()
  .max(120, 'Use an email address of 120 characters or fewer.').email('Enter a valid email address.');

const registerSchema = z.object({
  name: z.string({ error: 'Enter your name.' }).trim().min(1, 'Enter your name.').max(40, 'Keep your name to 40 characters.'),
  email,
  password: z.string({ error: 'Choose a password.' }).min(8, 'Use at least 8 characters.').max(72, 'Use 72 characters or fewer.')
    // bcrypt ignores everything after 72 bytes, and accented or Urdu letters take more than one.
    .refine((p) => Buffer.byteLength(p) <= 72, 'That password is too long. Use fewer characters.'),
});

const loginSchema = z.object({
  email,
  password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.'),
});

// GET /api/auth/me: who is signed in, plus a CSRF token for later requests.
router.get('/me', (req, res) => {
  res.json({ user: req.user ? req.user.toPublic() : null, csrfToken: csrfToken(req, res) });
});

// POST /api/auth/register: new accounts are always students.
router.post('/register', limiter, asyncRoute(async (req, res) => {
  const data = parse(registerSchema, req.body);
  if (await User.exists({ email: data.email })) {
    throw conflict('An account with that email already exists. Sign in instead.', { email: 'This email is already registered.' });
  }
  const user = new User({ name: data.name, email: data.email, role: 'student' });
  await user.setPassword(data.password);
  await user.save();
  res.status(201).json({ user: user.toPublic(), csrfToken: startSession(res, user) });
}));

// POST /api/auth/login
router.post('/login', limiter, asyncRoute(async (req, res) => {
  const data = parse(loginSchema, req.body);
  const user = await User.findOne({ email: data.email }).select('+passwordHash');
  // Same message either way, so the form does not reveal which emails exist.
  if (!user || !(await user.checkPassword(data.password))) {
    throw unauthorized('That email and password do not match an account.');
  }
  res.json({ user: user.toPublic(), csrfToken: startSession(res, user) });
}));

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.json({ user: null, csrfToken: endSession(res) });
});

export default router;
