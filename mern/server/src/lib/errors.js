// An error with an HTTP status and optional per-field messages.
export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const badRequest = (msg, fields) => new HttpError(400, msg, fields);
export const unauthorized = (msg = 'Sign in to continue.') => new HttpError(401, msg);
export const forbidden = (msg = 'You do not have permission to do that.') => new HttpError(403, msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, msg);
export const conflict = (msg, fields) => new HttpError(409, msg, fields);
export const invalid = (fields, msg = 'Check the highlighted fields.') => new HttpError(422, msg, fields);
export const tooMany = (msg) => new HttpError(429, msg);

// Wraps an async route so thrown errors reach the error handler.
export const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
