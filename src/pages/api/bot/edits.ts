import type { APIRoute } from 'astro';
import { parseBotEdit } from '@shared/bot';
import { botContext, isResponse } from '../../../lib/bot-http';
import { queueEdit } from '../../../lib/desk-queue';
import { json, readJson } from '../../../lib/http';

export const POST: APIRoute = async ({ request, locals }) => {
  const ctx = botContext(request, locals);
  if (isResponse(ctx)) return ctx;
  const body = await readJson(request);
  if (!body.ok) return json({ error: 'invalid' }, 400);
  const parsed = parseBotEdit(body.value);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const saved = await queueEdit(ctx.db, {
    churchId: parsed.value.church_id,
    message: parsed.value.message,
    proposed: parsed.value.proposed_changes,
    contactName: 'ChurchBot',
  });
  if (!saved.ok) return json({ error: saved.error }, 404);
  return json({ id: saved.id, status: 'waiting' }, 201);
};
