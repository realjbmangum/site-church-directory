import { isCheckClassification, isDeskSource, sanitizePatch, type ChurchPatch, type DeskSource } from './desk.ts';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;

export interface BotCheckInput {
  church_id: string;
  classification: string;
  reason: string;
  evidence_url: string | null;
  checked_at: string | null;
  proposed_changes: ChurchPatch;
}

export interface BotEditInput {
  church_id: string;
  message: string | null;
  proposed_changes: ChurchPatch;
}

export interface BotNoteInput {
  source: DeskSource;
  id: string;
  body: string;
}

export type BotParse<T> = { ok: true; value: T } | { ok: false; error: 'invalid' | 'bad_action' | 'bad_status' };

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function id(value: unknown): string {
  const textValue = text(value, 81);
  return ID_RE.test(textValue) ? textValue : '';
}

function httpUrl(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.href.slice(0, 400);
  } catch {
    return null;
  }
}

function refusedDecision(body: Record<string, unknown>): 'bad_action' | 'bad_status' | null {
  if ('action' in body) return 'bad_action';
  if ('status' in body && body.status !== 'waiting') return 'bad_status';
  return null;
}

export function parseBotCheck(value: unknown): BotParse<BotCheckInput> {
  const body = record(value);
  if (!body) return { ok: false, error: 'invalid' };
  const refused = refusedDecision(body);
  if (refused) return { ok: false, error: refused };
  const church_id = id(body.church_id);
  const classification = text(body.classification, 40);
  const reason = text(body.reason, 1000);
  if (!church_id || !isCheckClassification(classification) || !reason) return { ok: false, error: 'invalid' };
  if (body.evidence_url != null && body.evidence_url !== '' && !httpUrl(body.evidence_url)) return { ok: false, error: 'invalid' };
  let checked_at: string | null = null;
  if (body.checked_at != null && body.checked_at !== '') {
    if (typeof body.checked_at !== 'string' || body.checked_at.length > 40 || !/^\d{4}-\d{2}-\d{2}/.test(body.checked_at)) {
      return { ok: false, error: 'invalid' };
    }
    checked_at = body.checked_at;
  }
  return {
    ok: true,
    value: {
      church_id,
      classification,
      reason,
      evidence_url: httpUrl(body.evidence_url),
      checked_at,
      proposed_changes: sanitizePatch(body.proposed_changes ?? {}),
    },
  };
}

export function parseBotEdit(value: unknown): BotParse<BotEditInput> {
  const body = record(value);
  if (!body) return { ok: false, error: 'invalid' };
  const refused = refusedDecision(body);
  if (refused) return { ok: false, error: refused };
  if ('pending_asset_key' in body || 'pending_asset_type' in body || 'pending_asset_role' in body) {
    return { ok: false, error: 'bad_action' };
  }
  if ('author' in body && body.author !== 'churchbot') return { ok: false, error: 'bad_action' };
  const church_id = id(body.church_id);
  const proposed_changes = sanitizePatch(body.proposed_changes ?? {});
  if (!church_id || Object.keys(proposed_changes).length === 0) return { ok: false, error: 'invalid' };
  const message = text(body.message, 2000);
  return { ok: true, value: { church_id, message: message || null, proposed_changes } };
}

export function parseBotNote(value: unknown): BotParse<BotNoteInput> {
  const body = record(value);
  if (!body) return { ok: false, error: 'invalid' };
  const refused = refusedDecision(body);
  if (refused) return { ok: false, error: refused };
  if ('author' in body && body.author !== 'churchbot') return { ok: false, error: 'bad_action' };
  if ('author_role' in body && body.author_role !== 'bot') return { ok: false, error: 'bad_action' };
  const source = text(body.source, 20);
  const rowId = id(body.id);
  const bodyText = text(body.body, 2000);
  if (!isDeskSource(source) || !rowId || !bodyText) return { ok: false, error: 'invalid' };
  return { ok: true, value: { source, id: rowId, body: bodyText } };
}
