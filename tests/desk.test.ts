import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseBotCheck, parseBotEdit, parseBotNote } from '../shared/bot.ts';
import { diffPatch, proofLines, queueStatus, submissionPatch } from '../shared/desk.ts';
import { bearerToken, botPathDenied, tokensMatch } from '../src/lib/bot-auth.ts';
import { readAccessToken } from '../src/lib/access.ts';
import { safeAdminPath } from '../src/lib/http.ts';

test('the access check reads Cf-Access-Jwt-Assertion before the cookie', () => {
  const request = new Request('https://findachurch.directory/admin', {
    headers: {
      'Cf-Access-Jwt-Assertion': 'header-token',
      Cookie: 'CF_Authorization=cookie-token',
    },
  });
  assert.equal(readAccessToken(request), 'header-token');
  const cookieOnly = new Request('https://findachurch.directory/admin', {
    headers: { Cookie: 'CF_Authorization=cookie-token' },
  });
  assert.equal(readAccessToken(cookieOnly), 'cookie-token');
});

test('an unset bot token denies every /api/bot path before a route runs', () => {
  const env = {};
  for (const path of ['/api/bot', '/api/bot/', '/api/bot/queue', '/api/bot/checks', '/api/bot/edits', '/api/bot/notes', '/api/bot/nope']) {
    assert.equal(botPathDenied(path, new Request(`https://findachurch.directory${path}`), env), true);
  }
  const post = new Request('https://findachurch.directory/api/bot/checks', { method: 'POST', body: '{}' });
  assert.equal(botPathDenied('/api/bot/checks', post, env), true);
  assert.equal(botPathDenied('/admin', new Request('https://findachurch.directory/admin'), env), false);
  assert.equal(botPathDenied('/api/admin/check', new Request('https://findachurch.directory/api/admin/check'), env), false);
  const configured = { CHURCHBOT_TOKEN: 'desk-token' };
  const wrong = new Request('https://findachurch.directory/api/bot/queue', { headers: { Authorization: 'Bearer nope' } });
  const right = new Request('https://findachurch.directory/api/bot/checks', { headers: { Authorization: 'Bearer desk-token' } });
  assert.equal(botPathDenied('/api/bot/queue', wrong, configured), true);
  assert.equal(botPathDenied('/api/bot/checks', right, configured), false);
});

test('bot token compare does not treat a shorter token as a match', () => {
  assert.equal(bearerToken('Bearer desk-token'), 'desk-token');
  assert.equal(bearerToken('Basic desk-token'), null);
  assert.equal(tokensMatch('desk-token', 'desk-token'), true);
  assert.equal(tokensMatch('desk-token', 'desk-token-2'), false);
  assert.equal(tokensMatch('short', 'desk-token'), false);
});

test('the bot cannot set a decided status or send an approve action', () => {
  const applied = parseBotCheck({
    church_id: 'amity-presbyterian-church-charlotte',
    classification: 'minor_update',
    reason: 'Phone changed',
    status: 'applied',
    proposed_changes: { phone: '(704) 555-0100' },
  });
  assert.equal(applied.ok, false);
  if (!applied.ok) assert.equal(applied.error, 'bad_status');

  const approve = parseBotEdit({
    church_id: 'amity-presbyterian-church-charlotte',
    action: 'approve',
    proposed_changes: { phone: '(704) 555-0100' },
  });
  assert.equal(approve.ok, false);
  if (!approve.ok) assert.equal(approve.error, 'bad_action');

  const waiting = parseBotCheck({
    church_id: 'amity-presbyterian-church-charlotte',
    classification: 'likely_closed',
    reason: 'The site says the final service already happened.',
    proposed_changes: { proof_quote: 'Final service October 18.', status: 'deleted', slug: 'hacked' },
  });
  assert.equal(waiting.ok, true);
  if (waiting.ok) {
    assert.equal(waiting.value.proposed_changes.status, undefined);
    assert.equal('slug' in waiting.value.proposed_changes, false);
    assert.equal(waiting.value.proposed_changes.proof_quote, 'Final service October 18.');
  }
});

test('a bot note has to name a real desk source and cannot impersonate a person', () => {
  const note = parseBotNote({ source: 'check', id: 'fixture-check-beloved', body: 'Checked the homepage.' });
  assert.equal(note.ok, true);
  const impersonate = parseBotNote({ source: 'check', id: 'fixture-check-beloved', body: 'Hi', author: 'brian@localhost' });
  assert.equal(impersonate.ok, false);
  const missing = parseBotEdit({ church_id: 'amity-presbyterian-church-charlotte', proposed_changes: { slug: 'nope' } });
  assert.equal(missing.ok, false);
});

test('queue filters map checks and inbox onto their own statuses', () => {
  assert.equal(queueStatus('check', 'approved'), 'applied');
  assert.equal(queueStatus('check', 'rejected'), null);
  assert.equal(queueStatus('inbox', 'waiting'), 'unsorted');
  assert.equal(queueStatus('submission', 'dismissed'), null);
});

test('a diff shows the proposal beside the current listing and keeps proof visible', () => {
  const current = { phone: '(704) 537-3484', proof_quote: 'Sunday | 11:00 AM', proof_url: 'https://www.amitypc.org/', date_checked: '2026-11-22', status: 'open' };
  const proposed = submissionPatch({
    name: 'Harbor Light Fellowship',
    city: 'Charlotte',
    phone: '(704) 555-0144',
  });
  assert.equal(proposed.status, 'open');
  assert.equal(proposed.name, 'Harbor Light Fellowship');
  const lines = diffPatch(current, { phone: '(704) 537-0190', proof_quote: 'Worship in English is at 11:00 AM on Sunday.' });
  const phone = lines.find((line) => line.key === 'phone');
  assert.equal(phone?.current, '(704) 537-3484');
  assert.equal(phone?.proposed, '(704) 537-0190');
  assert.equal(phone?.changed, true);
  const proof = proofLines(current, { phone: '(704) 537-0190' });
  assert.equal(proof.find((line) => line.key === 'proof_quote')?.proposed, 'Unchanged');
  assert.equal(proof.find((line) => line.key === 'date_checked')?.current, '2026-11-22');
});

test('admin redirects stay on the desk', () => {
  assert.equal(safeAdminPath('/admin/item/check/fixture-check-beloved', '/admin'), '/admin/item/check/fixture-check-beloved');
  assert.equal(safeAdminPath('https://evil.example/admin', '/admin'), '/admin');
  assert.equal(safeAdminPath('//evil.example/admin', '/admin'), '/admin');
});

test('the new migration adds audit and notes and does not delete churches', () => {
  const sql = readFileSync(new URL('../migrations/0003_desk_audit.sql', import.meta.url), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS desk_audit/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS desk_notes/);
  assert.match(sql, /desk_status TEXT NOT NULL DEFAULT 'unsorted'/);
  assert.doesNotMatch(sql, /DELETE FROM churches/i);
  assert.doesNotMatch(sql, /DROP TABLE churches/i);
});

test('bot write paths do not update churches or approve a row', () => {
  const files = [
    '../src/lib/desk-queue.ts',
    '../src/pages/api/bot/checks.ts',
    '../src/pages/api/bot/edits.ts',
    '../src/pages/api/bot/notes.ts',
    '../src/pages/api/bot/queue.ts',
    '../src/pages/api/bot/item.ts',
  ];
  for (const file of files) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /UPDATE\s+churches\b/i);
    assert.doesNotMatch(source, /DELETE\s+FROM\s+churches\b/i);
    assert.doesNotMatch(source, /status\s*=\s*'approved'/);
    assert.doesNotMatch(source, /status\s*=\s*'applied'/);
    assert.doesNotMatch(source, /from ['"].*desk-actions/);
  }
});
