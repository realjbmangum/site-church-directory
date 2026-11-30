# Admin desk

The public site is https://findachurch.directory. The desk is where Brian approves changes and ChurchBot proposes them. A church row changes only when Brian approves. Closed churches stay in the database with `status = 'closed'` and a `closed_reason`. Rows are not deleted.

This file is the operator note. It does not deploy the Worker, apply a remote migration, set a secret, or attach a domain.

## Routes

Human pages, behind Cloudflare Access in production:

| Page | Route |
| --- | --- |
| Queue | `GET /admin` |
| Filters | `GET /admin?source=submission\|edit\|check\|inbox&state=waiting\|approved\|rejected\|dismissed\|sorted` |
| Detail, diff, proof, notes | `GET /admin/item/:source/:id` |
| Weekly numbers | `GET /admin/week` |
| Record a check or a photo | `GET /admin/record` |

`/admin/submissions`, `/admin/edits`, `/admin/checks`, and `/admin/inbox` redirect into the queue.

Human actions are same-origin form posts. They sit behind the same Access application:

| Action | Route | Fields |
| --- | --- | --- |
| Approve or reject a submission | `POST /api/admin/submission` | `id`, `action=approve\|reject`, optional `next` |
| Approve or reject an edit | `POST /api/admin/edit` | `id`, `action=approve\|reject`, optional `next` |
| Record, approve, or dismiss a check | `POST /api/admin/check` | `action=create\|approve\|dismiss` ( `apply` still approves) |
| Propose a photo or logo | `POST /api/admin/photo` | multipart `church_id`, `role`, `file` |
| Add a note | `POST /api/admin/note` | `source`, `id`, `body`, optional `next` |
| Sort or dismiss mail | `POST /api/admin/inbox` | `id`, `action=sort\|dismiss` |

Sorting mail does not change a church. `next` has to start with `/admin`.

ChurchBot uses a different path. Do not put it behind Access:

| Action | Route |
| --- | --- |
| Read the queue | `GET /api/bot/queue` |
| Read one row, the current church, the proposal, and notes | `GET /api/bot/item?source=check&id=` |
| Add a waiting check | `POST /api/bot/checks` |
| Add a waiting edit | `POST /api/bot/edits` |
| Add a note | `POST /api/bot/notes` |

There is no bot approve route. A request that presents `CHURCHBOT_TOKEN` to `/admin` or `/api/admin` is refused.

## Migration to apply

`migrations/0003_desk_audit.sql` adds:

- `desk_audit`, written when a person approves, rejects, dismisses, or sorts. It stores the actor, the church id, and the listing before and after.
- `desk_notes`, the thread on a desk row. A note does not change a church.
- `inbox_messages.desk_status`, default `unsorted`. The email worker does not set this column. New mail stays unsorted.

`0001` and `0002` are already on the remote `church-directory` database. Do not re-apply them. Apply `0003` locally with `npm run db:migrate`. Apply it remotely only when Brian says so:

```bash
npx wrangler d1 migrations apply church-directory --remote
```

## Secret to set

On the site Worker (`church-directory`), not the email worker:

```bash
npx wrangler secret put CHURCHBOT_TOKEN
```

Generate a long random token and store it where ChurchBot can read it. Do not commit it, do not put it in `wrangler.jsonc`, and do not paste it into the desk.

Local `astro dev` reads `.dev.vars` (gitignored):

```
CHURCHBOT_TOKEN=replace-with-a-long-random-token
```

The desk pages are open on localhost without Access. The bot API still requires the bearer token, including on localhost.

## Cloudflare Access

Create one self-hosted application. It covers the human desk only.

1. Zero Trust > Access > Applications > Add an application > Self-hosted.
2. Name: `Find a Church desk`.
3. Session duration: 24 hours.
4. Add these public hostnames on `findachurch.directory`. Leave `/api/bot` off the application.
   - Path `/admin`
   - Path `/admin/*` if the form asks for a separate path and does not treat `/admin` as a prefix
   - Path `/api/admin`
   - Path `/api/admin/*` on the same condition
5. Policy name: `Brian`. Action: Allow. Include rule: Emails, the address Brian uses to sign in. Do not add Bypass, Service Auth, or Everyone.
6. Leave the default deny in place for everyone else.
7. Open the application and copy the Application Audience (AUD) tag.

Then set two plain variables on the site Worker. They are not secrets.

- `CF_ACCESS_TEAM_DOMAIN`: the team host, such as `your-team.cloudflareaccess.com` (no `https://`).
- `CF_ACCESS_AUD`: the AUD tag from step 7.

The Worker checks the token itself. It reads `Cf-Access-Jwt-Assertion` first. If that header is absent, it reads the `CF_Authorization` cookie. It verifies the signature with the team keys at `https://<CF_ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs`. The issuer has to be that team. When `CF_ACCESS_AUD` is set, the `aud` claim has to match it. A missing team domain, a missing token, or a bad signature returns 403 on pages and 401 on `/api/admin`.

Access on the custom domain does not cover a `workers.dev` hostname. The Worker still fails closed there once `CF_ACCESS_TEAM_DOMAIN` is set, because a request without a valid token is rejected. Sign in on https://findachurch.directory/admin.

Local `astro dev` skips the Access check for localhost only. A production build does not.

## Bot API contract

Auth on every bot route:

```
Authorization: Bearer <CHURCHBOT_TOKEN>
Content-Type: application/json
```

Wrong or missing token, including when `CHURCHBOT_TOKEN` is unset: `401` `{ "error": "unauthorized" }` for every path under `/api/bot`, and for every method. That response is sent before a route or the public 404 page runs. The body does not say whether the secret is unset.

`GET /api/bot/queue?source=check&state=waiting`

`source` is `submission`, `edit`, `check`, or `inbox`. Omit it for all four. `state` defaults to `waiting`. Other states: `approved`, `rejected`, `dismissed`, `sorted`. Checks store an approval as `applied`; the queue maps `state=approved` to that.

```json
{
  "waiting": { "submissions": 1, "edits": 1, "checks": 1, "inbox": 1 },
  "items": [
    {
      "source": "check",
      "id": "fixture-check-beloved",
      "status": "waiting",
      "title": "Beloved Community Church",
      "summary": "The church site says the congregation held its final service.",
      "church_id": "beloved-community-church-charlotte",
      "created_at": "2026-11-28T15:04:00.000Z"
    }
  ]
}
```

`GET /api/bot/item?source=check&id=fixture-check-beloved`

Returns the row title, status, message, evidence URL, a church snapshot (including `proof_quote`, `proof_url`, `date_checked`), `proposed` (allowlisted church fields only), and `notes`. `404` `{ "error": "not_found" }` when the id is missing.

`POST /api/bot/checks`

```json
{
  "church_id": "beloved-community-church-charlotte",
  "classification": "likely_closed",
  "reason": "The site says the final service was October 18, 2026.",
  "evidence_url": "https://www.belovedcc.org/",
  "checked_at": "2026-11-28T15:04:00.000Z",
  "proposed_changes": {
    "proof_quote": "Final service October 18, 2026.",
    "proof_url": "https://www.belovedcc.org/",
    "date_checked": "2026-11-28"
  }
}
```

`classification` is `unchanged`, `minor_update`, `major_update`, `likely_closed`, or `check_failed`. `status` may be omitted or `waiting`. Any other `status`, or an `action` field, is rejected. The insert always uses `waiting`. `201`:

```json
{ "id": "generated", "status": "waiting" }
```

On approve, `likely_closed` sets the church to `closed` and copies the reason into `closed_reason` when the proposal did not include one. That happens only on the human approve path.

`POST /api/bot/edits`

```json
{
  "church_id": "amity-presbyterian-church-charlotte",
  "message": "The contact page lists a new phone.",
  "proposed_changes": {
    "phone": "(704) 537-0190",
    "proof_quote": "Worship in English is at 11:00 AM on Sunday.",
    "proof_url": "https://www.amitypc.org/",
    "date_checked": "2026-11-28"
  }
}
```

At least one allowlisted field is required. `slug`, `id`, and asset keys are dropped or rejected. The contact name stored on the row is `ChurchBot`. `201` with `{ "id", "status": "waiting" }`.

`POST /api/bot/notes`

```json
{
  "source": "check",
  "id": "fixture-check-beloved",
  "body": "The homepage now says the last service was October 18."
}
```

`source` is `submission`, `edit`, `check`, or `inbox`. The author is stored as `churchbot`. A different `author` is rejected. `201` `{ "id": "generated" }`.

Allowlisted proposal fields are the public listing columns in `shared/desk.ts` (`CHURCH_PATCH_KEYS`): name, address, phone, website, service times, proof quote, proof URL, proof strength, date checked, status (`open` or `closed` only), closed reason, and the other researched fields. Unknown keys are ignored.

Errors use `{ "error": "invalid" }`, `{ "error": "bad_status" }`, `{ "error": "bad_action" }`, or `{ "error": "not_found" }`.
