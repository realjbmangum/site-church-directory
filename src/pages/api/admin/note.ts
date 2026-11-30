import type { APIRoute } from 'astro';
import { isDeskSource } from '@shared/desk';
import { actorEmail, getDb } from '../../../lib/db';
import { addDeskNote } from '../../../lib/desk-queue';
import { formText, originDenied, redirect, safeAdminPath } from '../../../lib/http';

export const POST: APIRoute = async ({ request, locals }) => {
  if (originDenied(request)) return new Response('Forbidden', { status: 403 });
  const db = getDb(locals);
  const form = await request.formData();
  const source = formText(form, 'source', 20);
  const id = formText(form, 'id', 80);
  const next = safeAdminPath(formText(form, 'next', 240), '/admin');
  if (!db) return redirect(`${next}${next.includes('?') ? '&' : '?'}error=save_failed`);
  if (!isDeskSource(source) || !id) return redirect(`${next}${next.includes('?') ? '&' : '?'}error=invalid`);
  const body = formText(form, 'body', 2000);
  if (!body) return redirect(`${next}${next.includes('?') ? '&' : '?'}error=missing`);
  const saved = await addDeskNote(db, { source, id, author: actorEmail(locals), role: 'human', body });
  if (!saved.ok) return redirect(`${next}${next.includes('?') ? '&' : '?'}error=not_found`);
  const join = next.includes('?') ? '&' : '?';
  return redirect(`${next}${join}done=noted`);
};
