import type { APIRoute } from 'astro';
import { isDeskSource } from '@shared/desk';
import { botContext, isResponse } from '../../../lib/bot-http';
import { json } from '../../../lib/http';
import { loadDeskDetail } from '../../../lib/desk-view';

export const GET: APIRoute = async ({ request, locals, url }) => {
  const ctx = botContext(request, locals);
  if (isResponse(ctx)) return ctx;
  const source = url.searchParams.get('source');
  const id = url.searchParams.get('id')?.trim() || '';
  if (!isDeskSource(source) || !id) return json({ error: 'invalid' }, 400);
  const detail = await loadDeskDetail(ctx.db, source, id);
  if (!detail) return json({ error: 'not_found' }, 404);
  return json({
    source: detail.source,
    id: detail.id,
    status: detail.status,
    title: detail.title,
    created_at: detail.createdAt,
    message: detail.message,
    evidence_url: detail.evidenceUrl,
    classification: detail.classificationLabel,
    church: detail.church
      ? {
          id: detail.church.id,
          slug: detail.church.slug,
          name: detail.church.name,
          status: detail.church.status,
          closed_reason: detail.church.closed_reason,
          phone: detail.church.phone,
          website: detail.church.website,
          email: detail.church.email,
          address: detail.church.address,
          city: detail.church.city,
          state: detail.church.state,
          zip: detail.church.zip,
          service_times: detail.church.service_times,
          languages_text: detail.church.languages_text,
          proof_quote: detail.church.proof_quote,
          proof_url: detail.church.proof_url,
          proof_strength: detail.church.proof_strength,
          date_checked: detail.church.date_checked,
          updated_at: detail.church.updated_at,
        }
      : null,
    proposed: detail.proposed,
    notes: detail.notes.map((note) => ({
      id: note.id,
      author: note.author,
      author_role: note.author_role,
      body: note.body,
      created_at: note.created_at,
    })),
  });
};
