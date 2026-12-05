# Tests for every iFind service

Run these from the `IPD` folder. Node 22+ is needed; nothing has to be installed for the production tests.

| Command | What runs | Writes to production? |
| --- | --- | --- |
| `npm run test:all` | local suites + read-only production tests | no |
| `npm run test:local` | each project's own tests | no |
| `npm run test:prod` | read-only production tests | no (a few rate-limit counters) |
| `npm run test:prod:write` | production tests + signed-in journeys | **yes** |
| `npm run test:full` | everything, including AI and publishing | **yes**, and spends AI credits |

Options for `node run-all.mjs`: `--local`, `--prod`, `--write`, `--ai`, `--publish`, `--full`, `--skip-e2e`,
`--only=<part of a suite name>[,...]` (for example `--prod --only=vectoriser,proxy`).

The local suites need each project's dependencies: `npm install` in `ifind`, `proxy-ifind` and
`proxy-resume-extractor`; a `.venv` in `vectoriser` and `internScraper`; `uv sync` in `resume-extractor-v3`.

## Changing a URL or domain

Edit [`urls.env`](urls.env). No test contains an address. A shell variable overrides the file for one run.
If you add or remove a Vercel deployment, update `IFIND_ORIGINS` and the proxy's `ORIGINS` together
(a test fails when they differ).

## Secrets

Copy `secrets.env.example` to `secrets.env` (gitignored). Every value is optional; tests that need a missing one are
reported as skipped, so read the skip reasons before trusting a green run.

To enable the check that each deployment reaches its database and the other services:

1. Generate a value: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
2. Add `HEALTH_CHECK_SECRET=<value>` to the web app's `ifind/.env.local`, push it to the deployments the usual way
   (`ifind/scripts/push-repo-secrets.mjs`) and redeploy.
3. Put the same value in `prod-tests/secrets.env`.

## What the suites cover

| Suite | Checks |
| --- | --- |
| `10-health` | every origin and service is up, same commit everywhere, deployed commit = local HEAD |
| `20-web-public` | public pages, redirects, assets, security headers, public listings |
| `21-web-security` | every API route in `ifind/app/api` refuses signed-out and forged callers (read from the source, so new routes are covered), CSRF, body limits, login validation, secret-protected endpoints |
| `25-proxy` | origin pool, circuit breakers, sticky sessions, redirects, resume proxy |
| `30-vectoriser` | encoding, validation, graph search |
| `31-scraper` | API key and webhook protection, CORS, Chrome diagnostics, read-only scam analysis |
| `32-extractor` | PDF extraction, file validation |
| `40-integration` | web app ↔ database and services, vectoriser graph ↔ web listings, extractor → vectoriser, listing → scam detector |
| `50-journeys` | (`--write`) student, resume, employer, company and campus features end to end |
| `60-moderator` | (moderator account) every panel list and page, looking only |

A new public API route must be added to `PUBLIC_ROUTES` in [`lib/routes.mjs`](lib/routes.mjs), or the access test fails.

**TODO (`⚠`) lines** are known gaps that do not fail the run. Remove the `todo` marker once a gap is fixed.

## What the write tests leave behind

They create two students, one employer, one company and one join-by-code campus, all named `e2e_` / `E2E TEST`, then
delete them. No real student is notified: the campus is never listed and listings are never approved.

- Account deletion in iFind is a soft delete, so the three account rows (and their notifications, chat and audit
  records) stay in the database. Filter on the `e2e_` prefix to purge them.
- The resume journey uploads a made-up PDF to image storage and deletes it afterwards.
- `--publish` submits one listing from an unverified company. It cannot go live by itself, but moderators may see it
  or be notified.
- If a run is interrupted, look for lines starting with `CLEANUP:` and for `e2e_` records.
- Sign-up is limited to 10 per hour per address, so run the write tests at most a few times an hour.

Not covered: real LinkedIn sign-in, delivered email, a real scrape job, Telegram posting, moderator actions
(approve, ban), the pipeline endpoints that rewrite data, the mobile APK and clicking through the UI in a browser
(pages are requested, not rendered).
