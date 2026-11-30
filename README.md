# Find a Church

Charlotte pilot of a church directory. Listings are checked against each church’s own website. The public site reads Cloudflare D1. Photos and logos go in R2. A review desk is the only way a public listing changes.

The site Worker deploys from `wrangler.jsonc`. This repo does not attach a domain or write to the remote database.

## Run it locally

```bash
npm install
npm run db:setup
npm run dev
```

Open http://localhost:4321

`db:setup` applies the local D1 migrations, then loads `data/charlotte/`, then loads `data/charlotte/church_attributes.sql`. The dev server reads that same local database (`.wrangler/state/v3`). The attribute seed is the researched church type and filters. It is local only. Coordinates come from `data/charlotte/geocodes.json`, built with the free US Census Bureau geocoder:

```bash
npm run db:geocode
```

The admin desk is open on localhost while `astro dev` is running. A production build does not open it. Cloudflare Access has to sit in front of `/admin` and `/api/admin`, and `CF_ACCESS_TEAM_DOMAIN` has to be set, or those routes stay closed. ChurchBot uses `CHURCHBOT_TOKEN` on `/api/bot` and is not part of that Access app. See `docs/ADMIN-DESK.md`.

Optional local queue fixtures, after `db:setup`:

```bash
npm run db:seed-desk
```

That script refuses `--remote`. It inserts a few waiting rows into the local database only.

## What is in the pilot

- 158 verified churches on the live site, with a plain church type and researched filters from each church's own site
- Home, Charlotte metro, map (Leaflet and OpenStreetMap), church pages, denomination hubs, city pages, and an analytics page
- Submit a church and suggest a correction. Both create desk rows.
- Admin desk at `/admin`: one queue for submissions, edits, listing checks, and inbox mail. The detail view shows the proposal beside the current listing, plus the proof quote, proof URL, and date checked. Approve writes the listing and an audit row. Reject, dismiss, and notes do not.
- ChurchBot can add waiting checks, waiting edits, and notes through `/api/bot`. It cannot approve or write `churches`.
- Churches are `open` or `closed`. Rows are not deleted. A closed church keeps `closed_reason`.
- Search filters for church type, service day and time, language, and the facts a church states on its own site
- Sitemap index, canonical URLs, Church JSON-LD, robots.txt
- A separate email inbox worker at `workers/email-inbox`. It writes only to `inbox_messages`.

## What is already live

- https://findachurch.directory is attached and serving the site.
- Remote D1 database `church-directory` has `migrations/0001_init.sql` and `migrations/0002_church_attributes.sql` applied, with 158 churches.
- R2 bucket `church-directory-assets` is bound as `ASSETS_BUCKET`. It stays empty until a photo is approved on the desk.

## Still to do before the desk is live in production

This repo does not deploy, set secrets, attach domains, or write to remote D1.

1. Apply `migrations/0003_desk_audit.sql` to the remote database when Brian approves it. That adds `desk_audit`, `desk_notes`, and `inbox_messages.desk_status`.
2. Create the Cloudflare Access application and policy for `/admin` and `/api/admin`, then set `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD`. Steps are in `docs/ADMIN-DESK.md`.
3. Set the Worker secret `CHURCHBOT_TOKEN` for the bot API. Do not commit the token.
4. Email routing for the inbox worker is still off. See `workers/email-inbox/ACTIVATION.md`. Do not deploy that worker until the rule is chosen.

A production deploy of the site Worker is a separate approval. Workers Builds runs `npm run build` and `npx wrangler deploy`. Do not attach a domain from this repo.
