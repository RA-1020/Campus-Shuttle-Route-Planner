import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models/User.js';
import { HttpError, forbidden, unauthorized } from '../lib/errors.js';

export const AUTH_COOKIE = 'shuttle_session';
export const CSRF_COOKIE = 'shuttle_csrf';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.cookieSecure,
  maxAge: WEEK_MS,
  path: '/',
});

// Signs the user in: a JWT in an HttpOnly cookie plus a fresh CSRF token.
export function startSession(res, user) {
  const token = jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie(AUTH_COOKIE, token, cookieOptions());
  return issueCsrf(res);
}

export function endSession(res) {
  res.clearCookie(AUTH_COOKIE, { path: '/' });
  return issueCsrf(res);
}

// Double-submit CSRF token: kept in an HttpOnly cookie, sent back in a header.
export function issueCsrf(res) {
  const token = crypto.randomBytes(32).toString('hex');
  res.cookie(CSRF_COOKIE, token, cookieOptions());
  return token;
}

export function csrfToken(req, res) {
  return req.cookies[CSRF_COOKIE] || issueCsrf(res);
}

// Loads req.user when a valid session cookie is present.
export async function loadUser(req, _res, next) {
  const token = req.cookies[AUTH_COOKIE];
  if (!token) return next();
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    req.user = await User.findById(payload.sub);
  } catch {
    req.user = null;
  }
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden(`Only ${roles.map((r) => `${r}s`).join(' and ')} can do that.`));
  next();
};

// Every request that changes data must echo the CSRF cookie in X-CSRF-Token.
export function requireCsrf(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const cookie = Buffer.from(String(req.cookies[CSRF_COOKIE] || ''));
  const header = Buffer.from(req.get('X-CSRF-Token') || '');
  // Compare lengths in bytes: timingSafeEqual throws when they differ.
  const ok = cookie.length > 0 && cookie.length === header.length && crypto.timingSafeEqual(cookie, header);
  if (!ok) return next(forbidden('Your session has expired. Reload the page and try again.'));
  next();
}

// Bodies must be JSON.
export function requireJson(req, _res, next) {
  // Bodyless actions (approve, issue a key) are fine; any body must be JSON.
  const hasBody = Number(req.get('content-length') || 0) > 0 || req.get('transfer-encoding') !== undefined;
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody && !req.is('application/json')) {
    return next(new HttpError(415, 'Send the request as JSON.'));
  }
  next();
}
