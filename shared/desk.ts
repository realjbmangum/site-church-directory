/** Fields an approved desk row is allowed to write onto a live church. */

export const CHURCH_PATCH_KEYS = [
  'name',
  'campus_name',
  'address',
  'city',
  'state',
  'zip',
  'phone',
  'website',
  'email',
  'service_times',
  'service_times_structured',
  'languages_text',
  'proof_quote',
  'proof_url',
  'proof_strength',
  'date_checked',
  'status',
  'closed_reason',
  'latitude',
  'longitude',
  'photo_key',
  'logo_key',
  'kids_youth',
  'worship_style',
  'theology',
  'young_adults',
  'lgbtq_stance',
  'outreach',
  'denomination_family_id',
  'denomination_body_id',
  'denomination_original',
  'denomination_evidence',
] as const;

export type ChurchPatchKey = (typeof CHURCH_PATCH_KEYS)[number];
export type ChurchPatch = Partial<Record<ChurchPatchKey, string | number | null>>;

function clip(key: ChurchPatchKey, value: string): string {
  const max = key === 'proof_quote' || key === 'service_times' || key === 'service_times_structured' ? 4000 : 500;
  return value.slice(0, max);
}

/** Drop anything that is not an allowlisted column. Slug and id never change here. */
export function sanitizePatch(input: unknown): ChurchPatch {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const source = input as Record<string, unknown>;
  const out: ChurchPatch = {};
  for (const key of CHURCH_PATCH_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const value = source[key];
    if (value == null || value === '') {
      out[key] = null;
      continue;
    }
    if (key === 'latitude' || key === 'longitude') {
      const num = typeof value === 'number' ? value : Number(String(value).trim());
      if (Number.isFinite(num)) out[key] = num;
      continue;
    }
    if (key === 'status') {
      if (value === 'open' || value === 'closed') out[key] = value;
      continue;
    }
    out[key] = clip(key, String(value).trim());
  }
  return out;
}

export function patchFromCheck(check: {
  classification: string;
  reason: string;
  proposed_changes: string | null;
  checked_at: string;
}): ChurchPatch {
  let proposed: unknown = {};
  if (check.proposed_changes) {
    try {
      proposed = JSON.parse(check.proposed_changes);
    } catch {
      proposed = {};
    }
  }
  const patch = sanitizePatch(proposed);
  if (check.classification === 'likely_closed' && patch.status == null) {
    patch.status = 'closed';
  }
  if (patch.status === 'closed' && patch.closed_reason == null && check.reason.trim()) {
    patch.closed_reason = check.reason.slice(0, 500);
  }
  if (patch.date_checked == null && check.checked_at) {
    patch.date_checked = check.checked_at.slice(0, 10);
  }
  return patch;
}

export function isEmptyPatch(patch: ChurchPatch): boolean {
  return Object.keys(patch).length === 0;
}

export const FIELD_LABELS: Record<ChurchPatchKey, string> = {
  name: 'Name',
  campus_name: 'Campus',
  address: 'Address',
  city: 'City',
  state: 'State',
  zip: 'ZIP',
  phone: 'Phone',
  website: 'Website',
  email: 'Email',
  service_times: 'Service times',
  service_times_structured: 'Service times (structured)',
  languages_text: 'Languages',
  proof_quote: 'Proof quote',
  proof_url: 'Proof URL',
  proof_strength: 'Proof strength',
  date_checked: 'Date checked',
  status: 'Status',
  closed_reason: 'Closed reason',
  latitude: 'Latitude',
  longitude: 'Longitude',
  photo_key: 'Photo',
  logo_key: 'Logo',
  kids_youth: 'Kids and youth',
  worship_style: 'Worship style',
  theology: 'Theology',
  young_adults: 'Young adults',
  lgbtq_stance: 'LGBTQ stance',
  outreach: 'Outreach',
  denomination_family_id: 'Denomination family',
  denomination_body_id: 'Denomination body',
  denomination_original: 'Denomination as stated',
  denomination_evidence: 'Denomination evidence',
};

export const PROOF_KEYS = ['proof_quote', 'proof_url', 'date_checked'] as const;

export const CHECK_CLASSIFICATIONS = ['unchanged', 'minor_update', 'major_update', 'likely_closed', 'check_failed'] as const;
export type CheckClassification = (typeof CHECK_CLASSIFICATIONS)[number];

export const CLASS_LABELS: Record<CheckClassification, string> = {
  unchanged: 'Unchanged',
  minor_update: 'Minor update',
  major_update: 'Major update',
  likely_closed: 'Likely closed',
  check_failed: 'Check failed',
};

export const DESK_SOURCES = ['submission', 'edit', 'check', 'inbox'] as const;
export type DeskSource = (typeof DESK_SOURCES)[number];

export const DESK_STATES = ['waiting', 'approved', 'rejected', 'dismissed', 'sorted'] as const;
export type DeskState = (typeof DESK_STATES)[number];

export function isDeskSource(value: string | undefined | null): value is DeskSource {
  return !!value && (DESK_SOURCES as readonly string[]).includes(value);
}

export function isDeskState(value: string | undefined | null): value is DeskState {
  return !!value && (DESK_STATES as readonly string[]).includes(value);
}

export function isCheckClassification(value: string): value is CheckClassification {
  return (CHECK_CLASSIFICATIONS as readonly string[]).includes(value);
}

export function sourceLabel(source: DeskSource): string {
  if (source === 'submission') return 'Submission';
  if (source === 'edit') return 'Edit';
  if (source === 'check') return 'Check';
  return 'Inbox';
}

export function statusLabel(status: string): string {
  if (status === 'applied' || status === 'approved') return 'Approved';
  if (status === 'unsorted') return 'Unsorted';
  if (status === 'sorted') return 'Sorted';
  if (status === 'waiting') return 'Waiting';
  if (status === 'rejected') return 'Rejected';
  if (status === 'dismissed') return 'Dismissed';
  return status;
}

/** Database status to query for a source and desk filter. Null means that source has no such rows. */
export function queueStatus(source: DeskSource, state: DeskState): string | null {
  if (source === 'submission' || source === 'edit') {
    if (state === 'waiting' || state === 'approved' || state === 'rejected') return state;
    return null;
  }
  if (source === 'check') {
    if (state === 'waiting') return 'waiting';
    if (state === 'approved') return 'applied';
    if (state === 'dismissed') return 'dismissed';
    return null;
  }
  if (state === 'waiting') return 'unsorted';
  if (state === 'dismissed') return 'dismissed';
  if (state === 'sorted') return 'sorted';
  return null;
}

export interface DiffLine {
  key: string;
  label: string;
  current: string;
  proposed: string;
  changed: boolean;
}

export function showValue(value: unknown): string {
  if (value == null || value === '') return 'Empty';
  return String(value);
}

function lineFor(key: ChurchPatchKey, current: Record<string, unknown> | null, proposed: ChurchPatch, inPatch: boolean): DiffLine {
  const currentText = showValue(current ? current[key] : null);
  if (!inPatch) {
    return { key, label: FIELD_LABELS[key], current: currentText, proposed: 'Unchanged', changed: false };
  }
  const raw = proposed[key];
  const cleared = raw == null || raw === '';
  const proposedText = cleared ? 'Clear this' : String(raw);
  const normalized = cleared ? 'Empty' : String(raw);
  return {
    key,
    label: FIELD_LABELS[key],
    current: currentText,
    proposed: proposedText,
    changed: currentText !== normalized,
  };
}

export function diffPatch(current: Record<string, unknown> | null, proposed: ChurchPatch): DiffLine[] {
  const lines: DiffLine[] = [];
  for (const key of CHURCH_PATCH_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(proposed, key)) continue;
    lines.push(lineFor(key, current, proposed, true));
  }
  return lines;
}

export function proofLines(current: Record<string, unknown> | null, proposed: ChurchPatch): DiffLine[] {
  return PROOF_KEYS.map((key) => lineFor(key, current, proposed, Object.prototype.hasOwnProperty.call(proposed, key)));
}

export function submissionPatch(row: {
  name: string;
  campus_name?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  phone?: string | null;
  website?: string | null;
  email?: string | null;
  languages_text?: string | null;
  service_times?: string | null;
}): ChurchPatch {
  const raw: Record<string, string> = { status: 'open' };
  const entries: [ChurchPatchKey, string | null | undefined][] = [
    ['name', row.name],
    ['campus_name', row.campus_name],
    ['address', row.address],
    ['city', row.city],
    ['state', row.state],
    ['zip', row.zip],
    ['phone', row.phone],
    ['website', row.website],
    ['email', row.email],
    ['languages_text', row.languages_text],
    ['service_times', row.service_times],
  ];
  for (const [key, value] of entries) {
    const text = value?.trim();
    if (text) raw[key] = text;
  }
  return sanitizePatch(raw);
}
