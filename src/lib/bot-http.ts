import { authorizeBot } from './bot-auth';
import { getDb } from './db';
import { json } from './http';

export function botContext(request: Request, locals: App.Locals): { db: D1Database } | Response {
  const env = (locals.runtime?.env ?? {}) as { CHURCHBOT_TOKEN?: string };
  if (authorizeBot(request, env) !== 'ok') {
    console.log(JSON.stringify({ event: 'bot_denied', path: new URL(request.url).pathname }));
    return json({ error: 'unauthorized' }, 401);
  }
  const db = getDb(locals);
  if (!db) return json({ error: 'unavailable' }, 503);
  return { db };
}

export function isResponse(value: { db: D1Database } | Response): value is Response {
  return value instanceof Response;
}
