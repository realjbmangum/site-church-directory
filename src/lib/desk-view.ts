import {
  CLASS_LABELS,
  diffPatch,
  isCheckClassification,
  patchFromCheck,
  proofLines,
  sanitizePatch,
  submissionPatch,
  type ChurchPatch,
  type DeskSource,
  type DiffLine,
} from '@shared/desk';
import type { ChurchRecord, DeskAuditRow, DeskNoteRow } from './queries';
import { getCheck, getChurchById, getEdit, getInboxMessage, getSubmission, listDeskAudit, listDeskNotes } from './queries';

export interface DeskDetail {
  source: DeskSource;
  id: string;
  title: string;
  status: string;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  church: ChurchRecord | null;
  message: string | null;
  evidenceUrl: string | null;
  classificationLabel: string | null;
  contact: string | null;
  assetNote: string | null;
  inboxBody: string | null;
  matchMethod: string | null;
  proof: DiffLine[];
  changes: DiffLine[];
  proposed: ChurchPatch;
  canApprove: boolean;
  canReject: boolean;
  canDismiss: boolean;
  closesOnApprove: boolean;
  notes: DeskNoteRow[];
  history: DeskAuditRow[];
}

function churchRecord(church: ChurchRecord | null): Record<string, unknown> | null {
  return church ? (church as unknown as Record<string, unknown>) : null;
}

function contactLine(name: string | null, email: string | null): string | null {
  const line = [name, email ? `(${email})` : ''].filter(Boolean).join(' ');
  return line || null;
}

async function finish(
  db: D1Database,
  detail: Omit<DeskDetail, 'notes' | 'history' | 'proof' | 'changes'> & { proposed: ChurchPatch },
): Promise<DeskDetail> {
  const current = churchRecord(detail.church);
  const [notes, history] = await Promise.all([
    listDeskNotes(db, detail.source, detail.id),
    listDeskAudit(db, detail.source, detail.id),
  ]);
  return {
    ...detail,
    proof: proofLines(current, detail.proposed),
    changes: diffPatch(current, detail.proposed),
    notes,
    history,
    closesOnApprove: detail.proposed.status === 'closed',
  };
}

export async function loadDeskDetail(db: D1Database, source: DeskSource, id: string): Promise<DeskDetail | null> {
  if (source === 'submission') {
    const row = await getSubmission(db, id);
    if (!row) return null;
    const church = row.church_id ? await getChurchById(db, row.church_id) : null;
    const proposed = submissionPatch(row);
    return finish(db, {
      source,
      id: row.id,
      title: row.name,
      status: row.status,
      createdAt: row.created_at,
      decidedBy: row.decided_by,
      decidedAt: row.decided_at,
      church,
      message: row.note,
      evidenceUrl: null,
      classificationLabel: null,
      contact: contactLine(row.submitter_name, row.submitter_email),
      assetNote: null,
      inboxBody: null,
      matchMethod: null,
      canApprove: row.status === 'waiting',
      canReject: row.status === 'waiting',
      canDismiss: false,
      closesOnApprove: false,
      proposed,
    });
  }

  if (source === 'edit') {
    const row = await getEdit(db, id);
    if (!row) return null;
    const church = row.church_id ? await getChurchById(db, row.church_id) : null;
    let parsed: unknown = {};
    try {
      parsed = JSON.parse(row.proposed_changes || '{}');
    } catch {
      parsed = {};
    }
    const proposed = sanitizePatch(parsed);
    const role = row.pending_asset_role === 'logo' ? 'logo' : 'photo';
    return finish(db, {
      source,
      id: row.id,
      title: row.church_name || church?.name || 'Suggested edit',
      status: row.status,
      createdAt: row.created_at,
      decidedBy: row.decided_by,
      decidedAt: row.decided_at,
      church,
      message: row.message,
      evidenceUrl: null,
      classificationLabel: null,
      contact: contactLine(row.contact_name, row.contact_email),
      assetNote: row.pending_asset_key ? `A ${role} is attached. It goes on the listing only if you approve.` : null,
      inboxBody: null,
      matchMethod: null,
      canApprove: row.status === 'waiting',
      canReject: row.status === 'waiting',
      canDismiss: false,
      closesOnApprove: false,
      proposed,
    });
  }

  if (source === 'check') {
    const row = await getCheck(db, id);
    if (!row) return null;
    const church = await getChurchById(db, row.church_id);
    const proposed = patchFromCheck(row);
    return finish(db, {
      source,
      id: row.id,
      title: row.church_name || church?.name || row.church_id,
      status: row.status,
      createdAt: row.created_at,
      decidedBy: row.decided_by,
      decidedAt: row.decided_at,
      church,
      message: row.reason,
      evidenceUrl: row.evidence_url,
      classificationLabel: isCheckClassification(row.classification) ? CLASS_LABELS[row.classification] : row.classification,
      contact: null,
      assetNote: null,
      inboxBody: null,
      matchMethod: null,
      canApprove: row.status === 'waiting',
      canReject: false,
      canDismiss: row.status === 'waiting',
      closesOnApprove: false,
      proposed,
    });
  }

  const row = await getInboxMessage(db, id);
  if (!row) return null;
  const church = row.matched_church_id ? await getChurchById(db, row.matched_church_id) : null;
  return finish(db, {
    source,
    id: row.id,
    title: row.subject || '(no subject)',
    status: row.desk_status,
    createdAt: row.received_at,
    decidedBy: null,
    decidedAt: null,
    church,
    message: null,
    evidenceUrl: null,
    classificationLabel: null,
    contact: contactLine(row.sender_name, row.sender_email),
    assetNote: null,
    inboxBody: row.text_body,
    matchMethod: row.match_method,
    canApprove: false,
    canReject: false,
    canDismiss: row.desk_status === 'unsorted',
    closesOnApprove: false,
    proposed: {},
  });
}
