import type { APIRoute } from 'astro';
import { parseBotNote } from '@shared/bot';
import { botContext, isResponse } from '../../../lib/bot-http';
import { addDeskNote } from '../../../lib/desk-queue';
import { json, readJson } from '../../../lib/http';

export const POST: APIRoute = async ({ request, locals }) => {
  const ctx = botContext(request, locals);
  if (isResponse(ctx)) return ctx;
  const body = await readJson(request);
  if (!body.ok) return json({ error: 'invalid' }, 400);
  const parsed = parseBotNote(body.value);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const saved = await addDeskNote(ctx.db, {
    source: parsed.value.source,
    id: parsed.value.id,
    author: 'churchbot',
    role: 'bot',
    body: parsed.value.body,
  });
  if (!saved.ok) return json({ error: saved.error }, 404);
  return json({ id: saved.id }, 201);
};
