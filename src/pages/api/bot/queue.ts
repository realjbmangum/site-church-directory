import type { APIRoute } from 'astro';
import { isDeskSource, isDeskState, type DeskSource, type DeskState } from '@shared/desk';
import { botContext, isResponse } from '../../../lib/bot-http';
import { json } from '../../../lib/http';
import { deskCounts, listDeskQueue } from '../../../lib/queries';

export const GET: APIRoute = async ({ request, locals, url }) => {
  const ctx = botContext(request, locals);
  if (isResponse(ctx)) return ctx;
  const sourceParam = url.searchParams.get('source');
  const stateParam = url.searchParams.get('state');
  const source: DeskSource | 'all' = sourceParam ? (isDeskSource(sourceParam) ? sourceParam : 'all') : 'all';
  if (sourceParam && !isDeskSource(sourceParam)) return json({ error: 'invalid' }, 400);
  const state: DeskState = stateParam && isDeskState(stateParam) ? stateParam : 'waiting';
  if (stateParam && !isDeskState(stateParam)) return json({ error: 'invalid' }, 400);
  const [counts, items] = await Promise.all([deskCounts(ctx.db), listDeskQueue(ctx.db, source, state)]);
  return json({
    waiting: {
      submissions: counts.submissions,
      edits: counts.edits,
      checks: counts.checks,
      inbox: counts.inboxUnsorted,
    },
    items: items.map((item) => ({
      source: item.source,
      id: item.id,
      status: item.status,
      title: item.title,
      summary: item.summary,
      church_id: item.church_id,
      created_at: item.created_at,
    })),
  });
};
