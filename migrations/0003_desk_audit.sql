-- Desk history and notes.
-- Apply locally with: npm run db:migrate
-- Do not run this against the remote D1 database until Brian approves it.
-- Churches are still never deleted. Approve remains the only write to a live listing.

CREATE TABLE IF NOT EXISTS desk_audit (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('submission', 'edit', 'check', 'inbox')),
  source_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('approve', 'reject', 'dismiss', 'sort')),
  church_id TEXT,
  before_json TEXT,
  after_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_desk_audit_row ON desk_audit (source, source_id, created_at);
CREATE INDEX IF NOT EXISTS idx_desk_audit_church ON desk_audit (church_id, created_at);

-- Notes between Brian and ChurchBot. A note does not change a church.
CREATE TABLE IF NOT EXISTS desk_notes (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('submission', 'edit', 'check', 'inbox')),
  source_id TEXT NOT NULL,
  author TEXT NOT NULL,
  author_role TEXT NOT NULL CHECK (author_role IN ('human', 'bot')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_desk_notes_row ON desk_notes (source, source_id, created_at);

-- Mail starts unsorted. Sorting it does not change a church.
-- The inbox worker inserts explicit columns and leaves this default in place.
ALTER TABLE inbox_messages ADD COLUMN desk_status TEXT NOT NULL DEFAULT 'unsorted';

CREATE INDEX IF NOT EXISTS idx_inbox_desk_status ON inbox_messages (desk_status, received_at);
