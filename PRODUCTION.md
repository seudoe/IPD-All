# PRODUCTION

Living doc: deployment strategy for iFind on free tiers. Status per section: **DECIDED**, **PROPOSED** (not yet agreed), **TODO**. Figures marked (unverified) come from notes, not from measurement.

## Constraints

- No paid CPU/GPU. Free tiers only: Vercel Hobby, Cloudflare Workers, Hugging Face Spaces, MongoDB (TBD).
- The risk is **time-wise load** (quota burn and bursts), not horizontal scale. Exhausting a Vercel quota pauses the whole project.

## 1. Main project (ifind): Vercel + Cloudflare — PROPOSED

ifind (Next.js) stays on Vercel. A Cloudflare Worker (`ifind-proxy`) sits in front and is the only public entry point.

### Vercel Hobby limits (unverified, from `forAGENT`)

| Limit | Value | Implication |
|---|---|---|
| Function invocations | 1M / month (~33k / day) | ~33 dynamic API calls per student per day at 1000 students |
| Active CPU | 4 h / month | ~14 ms CPU per call averaged over 1M calls |
| Provisioned memory | 360 GB-h / month | |
| Per function | 2 GB, 1 vCPU | |
| Max duration | 300 s | Only `admin/refresh-recommendations` sets `maxDuration` (300); other routes use the default |
| Bandwidth | 100 GB / month | |
| On exceeding any cap | Project paused until next cycle | Must be guarded against |

### Why a proxy

An LB adds nothing to a serverless app, but a gateway saves quota and shapes bursts:

1. **Hosted on Cloudflare, not Vercel.** A proxy on Vercel would burn the same invocations. Requests the Worker answers never reach Vercel.
2. **Edge cache** for public GETs (internship listings, public pages): 30-60 s with stale-while-revalidate. Never cache per-user or auth routes.
3. **Rate limiting** per IP and per user on login, register, resume upload, chat, career-assistant. Drop obvious bots.
4. **Quota guard:** the Worker counts requests forwarded to Vercel per day (KV or Durable Object). Above a daily budget (start: 30k), serve stale cache and return 429/503 for low-priority routes; keep login and apply alive.
5. **Burst smoothing:** token bucket per route; request coalescing for identical concurrent GETs.
6. **Origin lock:** the Worker adds a secret header; `proxy.ts` (Next middleware) rejects requests without it, so the `*.vercel.app` URL cannot bypass the limits. Keep `proxy.ts` minimal (it probably counts toward the quota).

### Four Vercel accounts + CI/CD — PROPOSED

`ifind/.github/workflows/deploy-vercel.yaml` deploys the `main` branch to 5 Vercel projects (accounts seudoe, ifind, maharaj, usen and sam-wlh-ds), each with its own origin URL; a 6th (vedrp) is an origin but not yet in the workflow. Before each deploy it pushes the env vars from the `ENV_LOCAL` secret plus `PROJECT_IDENTITY` (`scripts/sync-vercel-env.sh`). the proxy spreads requests across the origins (`ORIGINS` in `proxy-ifind/wrangler.jsonc`), so invocation and CPU quotas multiply by the number of origins. `ifind/scripts/push-repo-secrets.mjs` uploads the GitHub secrets from `.env.repo` and `.env.local`.

Pipeline: pinned Vercel CLI (`VERCEL_CLI_VERSION`), a `concurrency` group so rollouts do not overlap, and **seudoe deploys first as a canary**; ifind, maharaj, usen and sam-wlh-ds start only if it succeeds (`fail-fast: false` among those four, so one failing account does not block the others).

Prerequisites (manual, once per account):
- Create the Vercel project; run `vercel link` to get org and project ids; add 12 GitHub secrets (`VERCEL_TOKEN_{SEUDOE,IFIND,MAHARAJ,D}`; likewise `VERCEL_ORG_ID_*`, `VERCEL_PROJECT_ID_*`).
- Set the same env vars in all 4 projects. The session/JWT secrets **must be identical**, or users bounced between origins are logged out. Also set the origin-lock secret.

Risks:
- Using several Hobby accounts to multiply free quota may violate Vercel's fair-use / non-commercial terms and can get accounts suspended (unverified: read their terms).
- Hobby may block CLI deploys whose git commit author is not the account owner (unverified).
- Each account has its own Mongo connection pool, so connections multiply by 4; set a small `maxPoolSize` in `lib/db.ts`.
- Sticky sessions are not needed if the app is stateless apart from Mongo and cookies (not audited).

### ifind-proxy (Cloudflare Worker) — DEPLOYED

`proxy-ifind/` (own repo, submodule here), live at `https://ifind.internships.workers.dev` (worker `ifind`). Least-in-flight balancing across 6 origins, GET failover, per-isolate circuit breaker, per-IP rate limit (stricter on login/register/upload/chat), daily quota guard (Durable Object; soft 25k sheds low-priority paths, hard 32k sheds all but critical), edge cache (only `/_next/static/` until GET routes are audited), `x-origin-secret` header. Every request logs one JSON line (client geo/ASN, request, headers with cookies redacted, each attempt's origin and timing, response). Rate limit, breaker and in-flight counts are per isolate, so approximate. ifind's `proxy.ts` does not check the secret header yet. Failover and the breaker are untested.

### Open items

- Public hostname: custom domain (about $10/yr) vs `*.workers.dev`.
- Which ifind GET routes are cacheable (per-route audit).
- Per-route rate limits and the daily budget number.
- MongoDB limits and connection pooling (`lib/db.ts` sets no `maxPoolSize`).

## 2. resume-extractor proxy (`proxy-resume-extractor`) — BUILT, not deployed

Cloudflare Worker in front of 8 private HF Spaces (one per HF account, so no per-account quota pressure). Each Space runs one extraction at a time (`api.py`: 1 worker, further requests queue, 25 s timeout includes queue wait), so a Durable Object (`Dispatcher`) hands out one lease per Space and queues the rest (15 s, max 40). Network error / 502 / 503 / 504 retries on another Space (up to 3). A 10-minute cron probes `/health` (status must be `ok`) and keeps the free Spaces from sleeping. Not on Vercel: it would burn invocations for the whole extraction time. Spaces are private; the Worker sends the owner's HF token. Callers send `x-proxy-secret` (`RESUME_PROXY_SECRET` in ifind, `CLIENT_SECRET` in the Worker); `RESUME_EXTRACTOR_URL` points at the Worker.

Deploy: `resume-extractor-v3/.github/workflows/deploy-hf.yaml` pushes a trimmed tree to the Spaces (creates them private if missing), Space 1 as canary, then 2-8 (4 at a time), waiting for `/health`. Secrets `HF_USER_n`, `HF_TOKEN_n`. The Worker deploys from its own repo (`BACKENDS` variable, `HF_TOKENS`, `CLIENT_SECRET`, Cloudflare token/account).

Untested: failover, queue under load, and the HF flow end to end. Free-tier HF limits (Space count per account, restart quota) are unverified.

## 3. Backend (vectoriser / internScraper) proxy — TODO

## Architecture

Target state; sections 2 and 3 are not decided yet, so those parts are provisional (dashed).

```mermaid
flowchart LR
    U["Students / employers / moderators"] --> CF1

    subgraph CF["Cloudflare Workers (free)"]
        CF1["ifind-proxy<br/>cache, rate limit, quota guard, origin-lock header"]
        CF2["resume-proxy<br/>LB least-in-flight, cap 1 per backend, rate limit, failover"]
        CF3["backend-proxy<br/>path routing, shared secret, write-path pinning"]
    end

    CF1 -->|"LB + secret header"| VA["Vercel seudoe (canary)"]
    CF1 --> VB["Vercel ifind"]
    CF1 --> VC["Vercel maharaj"]
    CF1 --> VD["Vercel usen"]
    GH["GitHub Actions<br/>seudoe first, then ifind, maharaj, D"] -.->|"deploy"| VA
    GH -.-> VB
    GH -.-> VC
    GH -.-> VD

    VA -.->|"RESUME_EXTRACTOR_URL"| CF2
    VB -.-> CF2
    VC -.-> CF2
    VD -.-> CF2
    VA -.->|"VECTORISER_URL / INTERNSCRAPER_URL"| CF3
    VB -.-> CF3
    VC -.-> CF3
    VD -.-> CF3

    CF2 -.-> R1["resume-extractor Space 1"]
    CF2 -.-> R2["resume-extractor Space 2"]
    CF2 -.-> R3["resume-extractor Space 3 (spare)"]

    CF3 -.->|"reads: encode-resume, search"| VR["vectoriser replica (HF Space)"]
    CF3 -.->|"writes, batch: vectorize-*, recommend-all, rebuild-graph"| VP["vectoriser primary (HF Space)"]
    CF3 -.->|"process, scrape"| IS["internScraper (Render, single instance)"]

    VA --> DB[("MongoDB")]
    VB --> DB
    VC --> DB
    VD --> DB
    VP --> DB
    VR --> DB
    IS --> DB
    IS -.->|"auto-approved: vectorize"| CF3
```
