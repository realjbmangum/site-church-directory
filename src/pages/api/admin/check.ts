import type { APIRoute } from 'astro';
import { isCheckClassification, sanitizePatch } from '@shared/desk';
import { actorEmail, getDb } from '../../../lib/db';
import { applyCheck, dismissCheck } from '../../../lib/desk-actions';
import { queueCheck } from '../../../lib/desk-queue';
import { formText, originDenied, redirect, safeAdminPath } from '../../../lib/http';

function back(path: string, key: string, value: string): Response {
  const join = path.includes('?') ? '&' : '?';
  return redirect(`${path}${join}${key}=${value}`);
}

export const POST: APIRoute = async ({ request, locals }) => {
  if (originDenied(request)) return new Response('Forbidden', { status: 403 });
  const db = getDb(locals);
  if (!db) return redirect('/admin/record?error=save_failed');
  const form = await request.formData();
  const action = formText(form, 'action', 20);
  const actor = actorEmail(locals);

  if (action === 'create') {
    const churchId = formText(form, 'church_id', 120);
    const classification = formText(form, 'classification', 40);
    const reason = formText(form, 'reason', 1000);
    if (!churchId || !isCheckClassification(classification) || !reason) return redirect('/admin/record?error=missing');
    const raw: Record<string, string> = {};
    for (const field of ['service_times', 'phone', 'website', 'status', 'closed_reason', 'proof_quote', 'proof_url', 'proof_strength', 'date_checked'] as const) {
      const value = formText(form, field, field === 'service_times' || field === 'proof_quote' ? 2000 : 400);
      if (value) raw[field] = value;
    }
    const saved = await queueCheck(db, {
      churchId,
      classification,
      reason,
      evidenceUrl: formText(form, 'evidence_url', 400) || null,
      checkedAt: new Date().toISOString(),
      proposed: sanitizePatch(raw),
    });
    if (!saved.ok) return redirect('/admin/record?error=missing');
    return redirect(`/admin/item/check/${saved.id}?done=saved`);
  }

  const id = formText(form, 'id', 80);
  const next = safeAdminPath(formText(form, 'next', 240), id ? `/admin/item/check/${id}` : '/admin?source=check');
  const result = action === 'apply' || action === 'approve'
    ? await applyCheck(db, id, actor)
    : action === 'dismiss'
      ? await dismissCheck(db, id, actor)
      : { ok: false as const, error: 'invalid' };
  if (!result.ok) return back(next, 'error', result.error || 'invalid');
  return back(next, 'done', action === 'dismiss' ? 'dismissed' : 'approved');
};
