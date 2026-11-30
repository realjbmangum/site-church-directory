import { isDeskSource, type ChurchPatch, type DeskSource } from '@shared/desk';
import { first } from './db';

const TABLES: Record<DeskSource, string> = {
  submission: 'church_submissions',
  edit: 'church_edit_requests',
  check: 'church_listing_checks',
  inbox: 'inbox_messages',
};

export function deskTable(source: DeskSource): string {
  return TABLES[source];
}

export async function deskRowExists(db: D1Database, source: DeskSource, id: string): Promise<boolean> {
  if (!isDeskSource(source) || !id) return false;
  const row = await first<{ id: string }>(db, `SELECT id FROM ${TABLES[source]} WHERE id = ?`, id);
  return !!row;
}

/** Insert a waiting listing check. The churches table is not written. */
export async function queueCheck(
  db: D1Database,
  input: {
    churchId: string;
    classification: string;
    reason: string;
    evidenceUrl: string | null;
    checkedAt: string | null;
    proposed: ChurchPatch;
    id?: string;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: 'not_found' }> {
  const church = await first<{ id: string }>(db, `SELECT id FROM churches WHERE id = ?`, input.churchId);
  if (!church) return { ok: false, error: 'not_found' };
  const id = input.id || crypto.randomUUID();
  await db.prepare(
    `INSERT INTO church_listing_checks (
      id, church_id, checked_at, classification, reason, proposed_changes, evidence_url, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting')`,
  ).bind(
    id,
    input.churchId,
    input.checkedAt || new Date().toISOString(),
    input.classification,
    input.reason,
    JSON.stringify(input.proposed),
    input.evidenceUrl,
  ).run();
  return { ok: true, id };
}

/** Insert a waiting edit. The churches table is not written. */
export async function queueEdit(
  db: D1Database,
  input: {
    churchId: string;
    message: string | null;
    proposed: ChurchPatch;
    contactName?: string | null;
    contactEmail?: string | null;
    id?: string;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: 'not_found' }> {
  const church = await first<{ id: string; name: string }>(db, `SELECT id, name FROM churches WHERE id = ?`, input.churchId);
  if (!church) return { ok: false, error: 'not_found' };
  const id = input.id || crypto.randomUUID();
  await db.prepare(
    `INSERT INTO church_edit_requests (
      id, church_id, church_name, contact_name, contact_email, message, proposed_changes, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting')`,
  ).bind(
    id,
    church.id,
    church.name,
    input.contactName ?? null,
    input.contactEmail ?? null,
    input.message,
    JSON.stringify(input.proposed),
  ).run();
  return { ok: true, id };
}

/** Add a note. The churches table is not written. */
export async function addDeskNote(
  db: D1Database,
  input: { source: DeskSource; id: string; author: string; role: 'human' | 'bot'; body: string },
): Promise<{ ok: true; id: string } | { ok: false; error: 'not_found' }> {
  if (!(await deskRowExists(db, input.source, input.id))) return { ok: false, error: 'not_found' };
  const id = crypto.randomUUID();
  await db.prepare(
    `INSERT INTO desk_notes (id, source, source_id, author, author_role, body) VALUES (?, ?, ?, ?, ?, ?)`,
  ).bind(id, input.source, input.id, input.author, input.role, input.body).run();
  return { ok: true, id };
}
