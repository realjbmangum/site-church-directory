/**
 * Local desk fixtures. Refuses --remote.
 * Run after npm run db:setup so the church rows exist.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sqlString } from './directory.ts';

if (process.argv.includes('--remote')) {
  console.error('Refusing to seed the remote D1 database.');
  process.exit(1);
}

const root = join(import.meta.dirname, '..');
const when = '2026-11-28T15:04:00.000Z';
const amity = 'amity-presbyterian-church-charlotte';
const beloved = 'beloved-community-church-charlotte';
const editChanges = JSON.stringify({
  phone: '(704) 537-0190',
  proof_quote: 'Worship in English is at 11:00 AM on Sunday.',
  proof_url: 'https://www.amitypc.org/',
  date_checked: '2026-11-28',
});
const checkChanges = JSON.stringify({
  proof_quote: 'The site now says the congregation held its final service on October 18, 2026.',
  proof_url: 'https://www.belovedcc.org/',
  date_checked: '2026-11-28',
});

const sql = `
DELETE FROM desk_notes WHERE id IN ('fixture-note-bot', 'fixture-note-human')
  OR source_id IN ('fixture-submission-harbor', 'fixture-edit-amity', 'fixture-check-beloved', 'fixture-inbox-sunday');
DELETE FROM desk_audit WHERE source_id IN ('fixture-submission-harbor', 'fixture-edit-amity', 'fixture-check-beloved', 'fixture-inbox-sunday');
DELETE FROM church_submissions WHERE id = 'fixture-submission-harbor';
DELETE FROM church_edit_requests WHERE id = 'fixture-edit-amity';
DELETE FROM church_listing_checks WHERE id = 'fixture-check-beloved';
DELETE FROM inbox_messages WHERE id = 'fixture-inbox-sunday';

INSERT INTO church_submissions (
  id, name, address, city, state, zip, phone, website, denomination_family, denomination_body,
  languages_text, service_times, note, submitter_name, submitter_email, status, created_at
) VALUES (
  'fixture-submission-harbor',
  'Harbor Light Fellowship',
  '1200 South Blvd',
  'Charlotte',
  'NC',
  '28203',
  '(704) 555-0144',
  'https://example.com/harbor-light',
  'Nondenominational',
  NULL,
  'English',
  'Sunday | 10:00 AM',
  'A neighbor asked to add this congregation. The site is a fixture for the local desk.',
  'Local fixture',
  'fixture@localhost',
  'waiting',
  ${sqlString(when)}
);

INSERT INTO church_edit_requests (
  id, church_id, church_name, contact_name, contact_email, message, proposed_changes, status, created_at
)
SELECT
  'fixture-edit-amity',
  id,
  name,
  'ChurchBot',
  NULL,
  'The contact page lists a new main phone. Quote checked on the worship page.',
  ${sqlString(editChanges)},
  'waiting',
  ${sqlString(when)}
FROM churches WHERE id = ${sqlString(amity)};

INSERT INTO church_listing_checks (
  id, church_id, checked_at, classification, reason, proposed_changes, evidence_url, status, created_at
)
SELECT
  'fixture-check-beloved',
  id,
  ${sqlString(when)},
  'likely_closed',
  'The church site says the congregation held its final service on October 18, 2026.',
  ${sqlString(checkChanges)},
  'https://www.belovedcc.org/',
  'waiting',
  ${sqlString(when)}
FROM churches WHERE id = ${sqlString(beloved)};

INSERT INTO inbox_messages (
  id, dedupe_key, received_at, sender_name, sender_email, recipient, subject, text_body,
  matched_church_id, match_method, desk_status, created_at
)
SELECT
  'fixture-inbox-sunday',
  'fixture-inbox-sunday',
  ${sqlString(when)},
  'Sam Rivera',
  'sam@example.com',
  'hello@findachurch.directory',
  'Sunday time for Amity',
  'Hi, is the 11:00 AM service still in English? I am new to Charlotte.',
  id,
  'name',
  'unsorted',
  ${sqlString(when)}
FROM churches WHERE id = ${sqlString(amity)};

INSERT INTO desk_notes (id, source, source_id, author, author_role, body, created_at)
SELECT 'fixture-note-bot', 'check', 'fixture-check-beloved', 'churchbot', 'bot',
  'The homepage now says the last service was October 18. I left the listing open until you approve.',
  ${sqlString(when)}
WHERE EXISTS (SELECT 1 FROM church_listing_checks WHERE id = 'fixture-check-beloved');

INSERT INTO desk_notes (id, source, source_id, author, author_role, body, created_at)
SELECT 'fixture-note-human', 'check', 'fixture-check-beloved', 'brian@localhost', 'human',
  'Keep the quote if we mark it closed. Do not delete the row.',
  ${sqlString('2026-11-28T16:10:00.000Z')}
WHERE EXISTS (SELECT 1 FROM church_listing_checks WHERE id = 'fixture-check-beloved');
`;

mkdirSync(join(root, '.tmp'), { recursive: true });
const file = join(root, '.tmp/seed-desk.sql');
writeFileSync(file, sql);
execFileSync(
  'npx',
  ['wrangler', 'd1', 'execute', 'church-directory', '--local', '--persist-to', '.wrangler/state', '--file', file],
  { cwd: root, stdio: 'inherit' },
);
console.log('Desk fixtures are in the local database.');
