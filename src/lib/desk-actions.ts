import { patchFromCheck, sanitizePatch, type ChurchPatch } from '@shared/desk';
import { splitLanguages } from '@shared/languages';
import { parseServiceTimes } from '@shared/service-times';
import { familyForType } from '@shared/church-types';
import { churchSlug, slugify, uniqueSlug } from '@shared/slug';
import { first } from './db';

const now = () => new Date().toISOString();

type Guard = {
  table: 'church_submissions' | 'church_edit_requests' | 'church_listing_checks' | 'inbox_messages';
  column: 'status' | 'desk_status';
  id: string;
  value: string;
};

const SNAPSHOT = `SELECT id, slug, name, status, closed_reason, campus_name, address, city, state, zip,
  phone, website, email, service_times, languages_text, proof_quote, proof_url, proof_strength, date_checked,
  photo_key, logo_key, kids_youth, worship_style, theology, young_adults, lgbtq_stance, outreach,
  denomination_family_id, denomination_body_id, denomination_original, denomination_evidence,
  latitude, longitude, note, updated_at
  FROM churches WHERE id = ?`;

async function nextSlug(db: D1Database, name: string, city: string | null): Promise<string> {
  const base = churchSlug(name, city);
  let slug = base;
  let n = 2;
  while (await first<{ id: string }>(db, `SELECT id FROM churches WHERE id = ? OR slug = ?`, slug, slug)) {
    const suffix = `-${n++}`;
    slug = `${base.slice(0, 80 - suffix.length)}${suffix}`;
  }
  return slug;
}

async function ensureCity(db: D1Database, city: string | null, state: string | null): Promise<string | null> {
  if (!city) return null;
  const stateCode = (state || 'NC').slice(0, 2).toUpperCase();
  const existing = await first<{ id: string }>(db, `SELECT id FROM cities WHERE name = ? AND state = ?`, city, stateCode);
  if (existing) return existing.id;
  const usedRows = await db.prepare(`SELECT slug FROM cities`).all<{ slug: string }>();
  const used = new Set((usedRows.results ?? []).map((row) => row.slug));
  const id = uniqueSlug(slugify(city), used);
  await db.prepare(`INSERT INTO cities (id, metro_id, slug, name, state) VALUES (?, 'charlotte', ?, ?, ?)`).bind(id, id, city, stateCode).run();
  return id;
}

function existsSql(guard: Guard): string {
  return `EXISTS (SELECT 1 FROM ${guard.table} WHERE id = ? AND ${guard.column} = ?)`;
}

function patchStatements(
  db: D1Database,
  churchId: string,
  patch: ChurchPatch,
  cityId: string | null | undefined,
  guard: Guard,
  stamp: string,
): D1PreparedStatement[] {
  const exists = ` AND ${existsSql(guard)}`;
  const existsBinds = [guard.id, guard.value];
  const keys = Object.keys(patch) as (keyof ChurchPatch)[];
  const statements: D1PreparedStatement[] = [];
  if (keys.length > 0 || cityId !== undefined) {
    const sets = keys.map((key) => `${key} = ?`);
    const binds: unknown[] = keys.map((key) => patch[key]);
    if (cityId !== undefined) {
      sets.push('city_id = ?');
      binds.push(cityId);
    }
    sets.push('updated_at = ?');
    binds.push(stamp);
    statements.push(db.prepare(`UPDATE churches SET ${sets.join(', ')} WHERE id = ?${exists}`).bind(...binds, churchId, ...existsBinds));
  }
  if ('languages_text' in patch) {
    statements.push(db.prepare(`DELETE FROM church_languages WHERE church_id = ?${exists}`).bind(churchId, ...existsBinds));
    const languages = splitLanguages(typeof patch.languages_text === 'string' ? patch.languages_text : '');
    for (const language of languages) {
      statements.push(
        db.prepare(
          `INSERT INTO church_languages (church_id, language) SELECT ?, ? WHERE ${existsSql(guard)}`,
        ).bind(churchId, language, ...existsBinds),
      );
    }
  }
  if ('service_times' in patch) {
    statements.push(db.prepare(`DELETE FROM church_service_times WHERE church_id = ?${exists}`).bind(churchId, ...existsBinds));
    const slots = parseServiceTimes(typeof patch.service_times === 'string' ? patch.service_times : '');
    const structured = slots.length ? JSON.stringify(slots) : null;
    statements.push(
      db.prepare(`UPDATE churches SET service_times_structured = ? WHERE id = ?${exists}`).bind(structured, churchId, ...existsBinds),
    );
    const suffix = stamp.replace(/[^0-9]/g, '').slice(0, 14);
    slots.forEach((slot, index) => {
      statements.push(
        db.prepare(
          `INSERT INTO church_service_times (id, church_id, day, time_label, minutes, source_text, sort_order)
           SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${existsSql(guard)}`,
        ).bind(
          `${churchId}-t${index + 1}-${suffix}`,
          churchId,
          slot.day,
          slot.time_label,
          slot.minutes,
          slot.source_text,
          index + 1,
          ...existsBinds,
        ),
      );
    });
  }
  return statements;
}

function auditInsert(
  db: D1Database,
  guard: Guard,
  row: {
    actor: string;
    source: string;
    sourceId: string;
    action: string;
    churchId: string | null;
    before: unknown;
    after: unknown;
  },
): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO desk_audit (id, actor, source, source_id, action, church_id, before_json, after_json)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?
     WHERE ${existsSql(guard)}`,
  ).bind(
    crypto.randomUUID(),
    row.actor,
    row.source,
    row.sourceId,
    row.action,
    row.churchId,
    row.before == null ? null : JSON.stringify(row.before),
    row.after == null ? null : JSON.stringify(row.after),
    guard.id,
    guard.value,
  );
}

async function runDecision(db: D1Database, statements: D1PreparedStatement[]): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const results = await db.batch(statements);
    const last = results[results.length - 1];
    if (!last?.meta.changes) return { ok: false, error: 'already' };
    return { ok: true };
  } catch {
    console.log(JSON.stringify({ event: 'desk_write_failed' }));
    return { ok: false, error: 'save_failed' };
  }
}

async function snapshot(db: D1Database, churchId: string | null): Promise<Record<string, unknown> | null> {
  if (!churchId) return null;
  return first<Record<string, unknown>>(db, SNAPSHOT, churchId);
}

async function closedWithoutReason(db: D1Database, churchId: string, patch: ChurchPatch): Promise<boolean> {
  if (patch.status !== 'closed') return false;
  if (typeof patch.closed_reason === 'string' && patch.closed_reason.trim()) return false;
  const current = await first<{ closed_reason: string | null }>(db, `SELECT closed_reason FROM churches WHERE id = ?`, churchId);
  return !current?.closed_reason?.trim();
}

async function cityForPatch(db: D1Database, churchId: string, patch: ChurchPatch): Promise<string | null | undefined> {
  if (!('city' in patch) && !('state' in patch)) return undefined;
  const current = await first<{ city: string | null; state: string | null }>(db, `SELECT city, state FROM churches WHERE id = ?`, churchId);
  const city = (typeof patch.city === 'string' ? patch.city : patch.city === null ? null : current?.city) ?? null;
  const state = (typeof patch.state === 'string' ? patch.state : patch.state === null ? null : current?.state) ?? null;
  return ensureCity(db, city, state);
}

export async function approveSubmission(
  db: D1Database,
  id: string,
  actor: string,
): Promise<{ ok: true; slug: string } | { ok: false; error: string }> {
  const sub = await first<{
    id: string;
    name: string;
    status: string;
    campus_name: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    zip: string | null;
    phone: string | null;
    website: string | null;
    email: string | null;
    denomination_family: string | null;
    denomination_body: string | null;
    languages_text: string | null;
    service_times: string | null;
    note: string | null;
  }>(db, `SELECT * FROM church_submissions WHERE id = ?`, id);
  if (!sub) return { ok: false, error: 'missing' };
  if (sub.status !== 'waiting') return { ok: false, error: 'already' };

  const familyName = sub.denomination_family ? (familyForType(sub.denomination_family) || sub.denomination_family) : null;
  const family = familyName
    ? await first<{ id: string }>(db, `SELECT id FROM denomination_families WHERE name = ? COLLATE NOCASE`, familyName)
    : null;
  const body = sub.denomination_body
    ? await first<{ id: string }>(
        db,
        `SELECT id FROM denomination_bodies WHERE name = ? COLLATE NOCASE ${family ? 'AND family_id = ?' : ''}`,
        ...(family ? [sub.denomination_body, family.id] : [sub.denomination_body]),
      )
    : null;
  const slug = await nextSlug(db, sub.name, sub.city);
  const cityId = await ensureCity(db, sub.city, sub.state);
  const languages = splitLanguages(sub.languages_text);
  const slots = parseServiceTimes(sub.service_times);
  const stamp = now();
  const guard: Guard = { table: 'church_submissions', column: 'status', id, value: 'waiting' };
  const whereWaiting = `WHERE ${existsSql(guard)}`;
  const waitingBinds = [id, 'waiting'];
  const after = {
    id: slug,
    slug,
    name: sub.name,
    status: 'open',
    city_id: cityId,
    campus_name: sub.campus_name,
    address: sub.address,
    city: sub.city,
    state: sub.state,
    zip: sub.zip,
    phone: sub.phone,
    website: sub.website,
    email: sub.email,
    denomination_family_id: family?.id ?? null,
    denomination_body_id: body?.id ?? null,
    languages_text: languages.length ? languages.join('; ') : null,
    service_times: sub.service_times,
    note: sub.note,
    created_at: stamp,
    updated_at: stamp,
  };
  const statements: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO churches (
        id, slug, name, status, metro_id, city_id, campus_name, address, city, state, zip, phone, website, email,
        denomination_family_id, denomination_body_id, denomination_original, languages_text, service_times, service_times_structured,
        note, created_at, updated_at
      ) SELECT ?, ?, ?, 'open', 'charlotte', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      ${whereWaiting}`,
    ).bind(
      slug,
      slug,
      sub.name,
      cityId,
      sub.campus_name,
      sub.address,
      sub.city,
      sub.state,
      sub.zip,
      sub.phone,
      sub.website,
      sub.email,
      family?.id ?? null,
      body?.id ?? null,
      sub.denomination_body || sub.denomination_family,
      languages.length ? languages.join('; ') : null,
      sub.service_times,
      slots.length ? JSON.stringify(slots) : null,
      sub.note,
      stamp,
      stamp,
      ...waitingBinds,
    ),
  ];
  for (const language of languages) {
    statements.push(
      db.prepare(`INSERT INTO church_languages (church_id, language) SELECT ?, ? ${whereWaiting}`).bind(slug, language, ...waitingBinds),
    );
  }
  slots.forEach((slot, index) => {
    statements.push(
      db.prepare(
        `INSERT INTO church_service_times (id, church_id, day, time_label, minutes, source_text, sort_order)
         SELECT ?, ?, ?, ?, ?, ?, ? ${whereWaiting}`,
      ).bind(`${slug}-t${index + 1}`, slug, slot.day, slot.time_label, slot.minutes, slot.source_text, index + 1, ...waitingBinds),
    );
  });
  statements.push(
    auditInsert(db, guard, {
      actor,
      source: 'submission',
      sourceId: id,
      action: 'approve',
      churchId: slug,
      before: null,
      after,
    }),
  );
  statements.push(
    db.prepare(
      `UPDATE church_submissions SET status = 'approved', decided_by = ?, decided_at = ?, church_id = ? WHERE id = ? AND status = 'waiting'`,
    ).bind(actor, stamp, slug, id),
  );
  const decided = await runDecision(db, statements);
  if (!decided.ok) return decided;
  return { ok: true, slug };
}

export async function rejectSubmission(db: D1Database, id: string, actor: string): Promise<{ ok: boolean; error?: string }> {
  const sub = await first<{ status: string }>(db, `SELECT status FROM church_submissions WHERE id = ?`, id);
  if (!sub) return { ok: false, error: 'missing' };
  if (sub.status !== 'waiting') return { ok: false, error: 'already' };
  const stamp = now();
  const guard: Guard = { table: 'church_submissions', column: 'status', id, value: 'waiting' };
  return runDecision(db, [
    auditInsert(db, guard, {
      actor,
      source: 'submission',
      sourceId: id,
      action: 'reject',
      churchId: null,
      before: null,
      after: null,
    }),
    db.prepare(
      `UPDATE church_submissions SET status = 'rejected', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'waiting'`,
    ).bind(actor, stamp, id),
  ]);
}

export async function approveEdit(
  db: D1Database,
  bucket: R2Bucket | null,
  id: string,
  actor: string,
): Promise<{ ok: boolean; error?: string }> {
  const edit = await first<{
    id: string;
    church_id: string | null;
    status: string;
    proposed_changes: string;
    pending_asset_key: string | null;
    pending_asset_type: string | null;
    pending_asset_role: string | null;
  }>(db, `SELECT * FROM church_edit_requests WHERE id = ?`, id);
  if (!edit) return { ok: false, error: 'missing' };
  if (edit.status !== 'waiting') return { ok: false, error: 'already' };
  if (!edit.church_id) return { ok: false, error: 'missing' };
  const church = await first<{ slug: string }>(db, `SELECT slug FROM churches WHERE id = ?`, edit.church_id);
  if (!church) return { ok: false, error: 'missing' };

  let proposed: unknown = {};
  try {
    proposed = JSON.parse(edit.proposed_changes || '{}');
  } catch {
    proposed = {};
  }
  const patch = sanitizePatch(proposed);
  if (await closedWithoutReason(db, edit.church_id, patch)) return { ok: false, error: 'closed_reason' };
  if (edit.pending_asset_key) {
    if (!bucket) return { ok: false, error: 'save_failed' };
    const object = await bucket.get(edit.pending_asset_key);
    if (!object) return { ok: false, error: 'save_failed' };
    const ext = edit.pending_asset_type === 'image/png' ? 'png' : edit.pending_asset_type === 'image/webp' ? 'webp' : 'jpg';
    const role = edit.pending_asset_role === 'logo' ? 'logo' : 'photo';
    const finalKey = `churches/${church.slug}/${role}.${ext}`;
    await bucket.put(finalKey, object.body, { httpMetadata: { contentType: edit.pending_asset_type || 'image/jpeg' } });
    await bucket.delete(edit.pending_asset_key);
    if (role === 'logo') patch.logo_key = finalKey;
    else patch.photo_key = finalKey;
  }
  const stamp = now();
  const before = await snapshot(db, edit.church_id);
  const guard: Guard = { table: 'church_edit_requests', column: 'status', id, value: 'waiting' };
  const cityId = await cityForPatch(db, edit.church_id, patch);
  const statements = patchStatements(db, edit.church_id, patch, cityId, guard, stamp);
  const after = Object.keys(patch).length ? { ...patch, updated_at: stamp } : null;
  statements.push(
    auditInsert(db, guard, {
      actor,
      source: 'edit',
      sourceId: id,
      action: 'approve',
      churchId: edit.church_id,
      before,
      after,
    }),
  );
  statements.push(
    db.prepare(
      `UPDATE church_edit_requests SET status = 'approved', decided_by = ?, decided_at = ?, pending_asset_key = NULL WHERE id = ? AND status = 'waiting'`,
    ).bind(actor, stamp, id),
  );
  return runDecision(db, statements);
}

export async function rejectEdit(
  db: D1Database,
  bucket: R2Bucket | null,
  id: string,
  actor: string,
): Promise<{ ok: boolean; error?: string }> {
  const edit = await first<{ church_id: string | null; pending_asset_key: string | null; status: string }>(
    db,
    `SELECT church_id, pending_asset_key, status FROM church_edit_requests WHERE id = ?`,
    id,
  );
  if (!edit) return { ok: false, error: 'missing' };
  if (edit.status !== 'waiting') return { ok: false, error: 'already' };
  if (edit.pending_asset_key && bucket) await bucket.delete(edit.pending_asset_key);
  const stamp = now();
  const before = await snapshot(db, edit.church_id);
  const guard: Guard = { table: 'church_edit_requests', column: 'status', id, value: 'waiting' };
  return runDecision(db, [
    auditInsert(db, guard, {
      actor,
      source: 'edit',
      sourceId: id,
      action: 'reject',
      churchId: edit.church_id,
      before,
      after: null,
    }),
    db.prepare(
      `UPDATE church_edit_requests SET status = 'rejected', decided_by = ?, decided_at = ?, pending_asset_key = NULL WHERE id = ? AND status = 'waiting'`,
    ).bind(actor, stamp, id),
  ]);
}

export async function applyCheck(db: D1Database, id: string, actor: string): Promise<{ ok: boolean; error?: string }> {
  const check = await first<{
    id: string;
    church_id: string;
    status: string;
    classification: string;
    reason: string;
    proposed_changes: string | null;
    checked_at: string;
  }>(db, `SELECT * FROM church_listing_checks WHERE id = ?`, id);
  if (!check) return { ok: false, error: 'missing' };
  if (check.status !== 'waiting') return { ok: false, error: 'already' };
  const church = await first<{ id: string }>(db, `SELECT id FROM churches WHERE id = ?`, check.church_id);
  if (!church) return { ok: false, error: 'missing' };
  const patch = patchFromCheck(check);
  if (await closedWithoutReason(db, check.church_id, patch)) return { ok: false, error: 'closed_reason' };
  const stamp = now();
  const before = await snapshot(db, check.church_id);
  const guard: Guard = { table: 'church_listing_checks', column: 'status', id, value: 'waiting' };
  const cityId = await cityForPatch(db, check.church_id, patch);
  const statements = patchStatements(db, check.church_id, patch, cityId, guard, stamp);
  statements.push(
    auditInsert(db, guard, {
      actor,
      source: 'check',
      sourceId: id,
      action: 'approve',
      churchId: check.church_id,
      before,
      after: { ...patch, updated_at: stamp },
    }),
  );
  statements.push(
    db.prepare(
      `UPDATE church_listing_checks SET status = 'applied', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'waiting'`,
    ).bind(actor, stamp, id),
  );
  return runDecision(db, statements);
}

export async function dismissCheck(db: D1Database, id: string, actor: string): Promise<{ ok: boolean; error?: string }> {
  const check = await first<{ church_id: string; status: string }>(
    db,
    `SELECT church_id, status FROM church_listing_checks WHERE id = ?`,
    id,
  );
  if (!check) return { ok: false, error: 'missing' };
  if (check.status !== 'waiting') return { ok: false, error: 'already' };
  const stamp = now();
  const before = await snapshot(db, check.church_id);
  const guard: Guard = { table: 'church_listing_checks', column: 'status', id, value: 'waiting' };
  return runDecision(db, [
    auditInsert(db, guard, {
      actor,
      source: 'check',
      sourceId: id,
      action: 'dismiss',
      churchId: check.church_id,
      before,
      after: null,
    }),
    db.prepare(
      `UPDATE church_listing_checks SET status = 'dismissed', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'waiting'`,
    ).bind(actor, stamp, id),
  ]);
}

export async function sortInbox(
  db: D1Database,
  id: string,
  actor: string,
  next: 'sorted' | 'dismissed',
): Promise<{ ok: boolean; error?: string }> {
  const message = await first<{ matched_church_id: string | null; desk_status: string }>(
    db,
    `SELECT matched_church_id, desk_status FROM inbox_messages WHERE id = ?`,
    id,
  );
  if (!message) return { ok: false, error: 'missing' };
  if (message.desk_status !== 'unsorted') return { ok: false, error: 'already' };
  const guard: Guard = { table: 'inbox_messages', column: 'desk_status', id, value: 'unsorted' };
  return runDecision(db, [
    auditInsert(db, guard, {
      actor,
      source: 'inbox',
      sourceId: id,
      action: next === 'sorted' ? 'sort' : 'dismiss',
      churchId: message.matched_church_id,
      before: { desk_status: 'unsorted' },
      after: { desk_status: next },
    }),
    db.prepare(`UPDATE inbox_messages SET desk_status = ? WHERE id = ? AND desk_status = 'unsorted'`).bind(next, id),
  ]);
}
