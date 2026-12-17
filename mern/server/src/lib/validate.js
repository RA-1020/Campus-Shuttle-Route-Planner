import { invalid } from './errors.js';

// Parses data with a zod schema; throws 422 with one message per field.
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const fields = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0] ?? 'body';
    if (!fields[key]) fields[key] = issue.message;
  }
  throw invalid(fields);
}

export const isObjectId = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
