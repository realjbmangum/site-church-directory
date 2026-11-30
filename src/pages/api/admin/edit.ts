import type { APIRoute } from 'astro';
import { actorEmail, getBucket, getDb } from '../../../lib/db';
import { approveEdit, rejectEdit } from '../../../lib/desk-actions';
import { formText, originDenied, redirect, safeAdminPath } from '../../../lib/http';

function back(path: string, key: string, value: string): Response {
  const join = path.includes('?') ? '&' : '?';
  return redirect(`${path}${join}${key}=${value}`);
}

export const POST: APIRoute = async ({ request, locals }) => {
  if (originDenied(request)) return new Response('Forbidden', { status: 403 });
  const db = getDb(locals);
  if (!db) return redirect('/admin?source=edit&error=save_failed');
  const form = await request.formData();
  const id = formText(form, 'id', 80);
  const action = formText(form, 'action', 20);
  const next = safeAdminPath(formText(form, 'next', 240), id ? `/admin/item/edit/${id}` : '/admin?source=edit');
  const actor = actorEmail(locals);
  const bucket = getBucket(locals);
  const result = action === 'approve'
    ? await approveEdit(db, bucket, id, actor)
    : action === 'reject'
      ? await rejectEdit(db, bucket, id, actor)
      : { ok: false as const, error: 'invalid' };
  if (!result.ok) return back(next, 'error', result.error || 'invalid');
  return back(next, 'done', action === 'approve' ? 'approved' : 'rejected');
};
