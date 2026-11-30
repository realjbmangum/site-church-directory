import type { APIRoute } from 'astro';
import { actorEmail, getDb } from '../../../lib/db';
import { sortInbox } from '../../../lib/desk-actions';
import { formText, originDenied, redirect, safeAdminPath } from '../../../lib/http';

export const POST: APIRoute = async ({ request, locals }) => {
  if (originDenied(request)) return new Response('Forbidden', { status: 403 });
  const db = getDb(locals);
  const form = await request.formData();
  const id = formText(form, 'id', 80);
  const action = formText(form, 'action', 20);
  const next = safeAdminPath(formText(form, 'next', 240), '/admin?source=inbox');
  if (!db) return redirect('/admin?source=inbox&error=save_failed');
  const result = action === 'sort' || action === 'dismiss'
    ? await sortInbox(db, id, actorEmail(locals), action === 'sort' ? 'sorted' : 'dismissed')
    : { ok: false as const, error: 'invalid' };
  if (!result.ok) return redirect(`${next}${next.includes('?') ? '&' : '?'}error=${result.error || 'invalid'}`);
  const join = next.includes('?') ? '&' : '?';
  return redirect(`${next}${join}done=${action === 'sort' ? 'sorted' : 'dismissed'}`);
};
