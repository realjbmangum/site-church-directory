import type { APIRoute } from 'astro';
import { parseBotCheck } from '@shared/bot';
import { botContext, isResponse } from '../../../lib/bot-http';
import { queueCheck } from '../../../lib/desk-queue';
import { json, readJson } from '../../../lib/http';

export const POST: APIRoute = async ({ request, locals }) => {
  const ctx = botContext(request, locals);
  if (isResponse(ctx)) return ctx;
  const body = await readJson(request);
  if (!body.ok) return json({ error: 'invalid' }, 400);
  const parsed = parseBotCheck(body.value);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const saved = await queueCheck(ctx.db, {
    churchId: parsed.value.church_id,
    classification: parsed.value.classification,
    reason: parsed.value.reason,
    evidenceUrl: parsed.value.evidence_url,
    checkedAt: parsed.value.checked_at,
    proposed: parsed.value.proposed_changes,
  });
  if (!saved.ok) return json({ error: saved.error }, 404);
  return json({ id: saved.id, status: 'waiting' }, 201);
};
