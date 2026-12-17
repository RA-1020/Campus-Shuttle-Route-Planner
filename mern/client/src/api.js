// fetch() wrapper: JSON in and out, CSRF header on changes, errors as ApiError.
export class ApiError extends Error {
  constructor(status, message, fields = {}) {
    super(message);
    this.status = status;   // 0 = the server could not be reached
    this.fields = fields;   // per-field messages from 422 responses
  }
}

let csrfToken = '';
export const setCsrfToken = (token) => { if (token) csrfToken = token; };

export async function api(method, path, body) {
  const options = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (method !== 'GET') options.headers['X-CSRF-Token'] = csrfToken;
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  options.signal = controller.signal;

  let res;
  try {
    res = await fetch(`/api${path}`, options);
  } catch (err) {
    throw new ApiError(0, err.name === 'AbortError'
      ? 'The server took too long to answer. Try again.'
      : 'Could not reach the server. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) throw new ApiError(res.status, data?.error || `The server returned an error (${res.status}).`, data?.fields);
  if (data?.csrfToken) setCsrfToken(data.csrfToken);
  return data;
}

export const get = (path) => api('GET', path);
export const post = (path, body) => api('POST', path, body);
export const put = (path, body) => api('PUT', path, body);
export const patch = (path, body) => api('PATCH', path, body);
export const del = (path) => api('DELETE', path);
