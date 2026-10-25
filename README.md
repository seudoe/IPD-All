# iFind — Smart AI Internship & Talent Platform

iFind is an AI-powered internship discovery, verification, and recruitment ecosystem designed for university students, employers, and platform moderators. It brings together multi-source web intelligence, machine-learning scam detection, semantic vector recommendations, and automated resume analytics into a unified, secure platform.

---

## 🌟 Why iFind?

Students often face fragmented job listings scattered across dozens of portals, outdated posts, fraudulent postings asking for upfront fees, and generic search engines that ignore their actual coursework, projects, and skills. Employers struggle with high noise, mismatched candidate pools, and clunky hiring workflows.

iFind solves this by:
1. **Aggregating and deduplicating** genuine internship listings across the web.
2. **Scam-scoring and moderating** every listing with an automated ML pipeline before students see it.
3. **Semantically matching** students to internships using dual dense-and-sparse vector search on their actual resumes.
4. **Empowering direct university hiring** with an end-to-end applicant tracking and evaluation portal for verified employers.

---

## 🎯 Core Capabilities

### 🔍 1. Multi-Source Aggregation & Deduplication
- Continuously collects internship listings from 7+ major internship and career platforms (including Internshala, Indeed, Naukri, Unstop, Freshersworld, Letsintern, and GitHub).
- Implements strict SHA-256 fingerprinting based on canonical company name, job title, and location to eliminate duplicate listings across providers.

### 🛡️ 2. ML-Powered Scam Detection & Moderation Engine
- Every scraped listing and employer-submitted posting is analyzed across multiple safety vectors:
  - **Company Reputation & Domain Risk**: Identifies unverified or suspicious hiring domains.
  - **Text Anomalies & Phishing Patterns**: Flags suspicious phrases (e.g., upfront payment demands, training fees, deposit requests).
  - **Stipend Feasibility**: Spots anomalous or unrealistic stipend guarantees.
- **Automated Decision Matrix**:
  - `clear` (< 30 risk score) &rarr; Auto-approved and indexed into search graphs.
  - `review` (30–70 risk score) &rarr; Staged for manual verification in the human Moderator Portal.
  - `block` (&ge; 70 risk score) &rarr; Auto-rejected to protect applicants.

### 🧠 3. Advanced Resume Intelligence (3-Tier High-Availability Pipeline)
- Instant extraction of structured candidate profiles (education, skills, work history, projects, certifications) from PDF resumes with zero user-facing downtime:
  1. **Primary**: High-throughput dedicated custom ML extractor.
  2. **Secondary Fallback**: OpenAI GPT-4o for complex formatting.
  3. **Tertiary Fallback**: Google Gemini Flash when token quotas are constrained.
- **ATS Scoring & Gap Analysis**: Highlights keyword match percentages, role readiness, and suggested bullet point improvements.

### ⚡ 4. Semantic AI Recommendation Engine (Dual Vectors + HNSW Graph)
- Unlike basic keyword search, iFind builds a unified semantic index:
  - **15,000-dimensional boosted TF-IDF vectors** for precise technical keyword and tool matching.
  - **768-dimensional dense BERT embeddings** (`all-mpnet-base-v2`) for rich contextual and semantic domain alignment.
- **Hierarchical Navigable Small World (HNSW) Graphs**: Pre-computed graph traversals allow real-time k-NN semantic candidate recommendations without taxing runtime query latency. Updating a resume re-evaluates the graph specifically for that student.

### 💼 5. Modern Hiring Management for Employers
- **Employer Workspaces**: Manage team members with granular permissions (Owner, Admin, Recruiter).
- **Post & Lifecycle Management**: Draft, publish, pause, or auto-close internships based on application limits or deadlines.
- **Talent Pipeline & ATS**: Review applicants, rate candidates, track status transitions (Applied &rarr; Shortlisted &rarr; Interviewing &rarr; Selected / Rejected), and add internal recruiter notes.

### 🛡️ 6. Moderator & Platform Safety Portal
- Dedicated workspace for human moderators to oversee listings flagged by the scam detection engine.
- Complete audit trails, scraper health telemetry, error monitoring, and user/employer trust scoring.

---

## 👥 The Three User Experiences

```
                           ┌───────────────────────────────┐
                           │         iFind Platform        │
                           └───────────────┬───────────────┘
                                           │
         ┌─────────────────────────────────┼─────────────────────────────────┐
         ▼                                 ▼                                 ▼
┌─────────────────┐               ┌─────────────────┐               ┌─────────────────┐
│  Student Portal │               │ Employer Portal │               │ Moderator Panel │
└────────┬────────┘               └────────┬────────┘               └────────┬────────┘
         │                                 │                                 │
  • Talent Card & Profile           • Post Internships                • Scam Review Queue
  • HNSW Recommendations            • Candidate Pipeline              • Scraper Diagnostics
  • ATS Resume Analyzer             • Screening Questions             • Employer Verification
  • AI Career Assistant             • Recruiter Team Roles            • Platform Telemetry
  • Application Tracker             • Applicant Kanban & Notes        • Safe Vector Approval
```

---

## 🔄 End-to-End Processing Workflow

```mermaid
flowchart TD
    subgraph Sourcing["1. Ingestion & Sourcing"]
        SCR["Web Scrapers (7 Job Sites)"]
        EMP_POST["Employer Posted Roles"]
    end

    subgraph Security["2. Verification & Safety"]
        SCAM["ML Scam & Risk Engine<br/>Text, URL, Company & Stipend Analysis"]
        MOD_QUEUE["Moderator Review Queue<br/>(Flagged Posts)"]
        APPROVED["Approved & Fingerprinted"]
    end

    subgraph Intelligence["3. AI & Embeddings"]
        PARSER["3-Tier Resume Extractor<br/>Custom ML → GPT-4o → Gemini"]
        VEC["Dual Vectorisation<br/>TF-IDF (15k) + BERT (768)"]
        HNSW["HNSW Semantic Graph Engine"]
    end

    subgraph Matching["4. Discovery & Delivery"]
        SEARCH["Filtered Search & Browse"]
        RECOMMEND["Personalized Recommendations"]
        APPLY["Direct Application & Pipeline Tracking"]
    end

    SCR --> SCAM
    EMP_POST --> SCAM
    SCAM -->|Risk < 30| APPROVED
    SCAM -->|Risk 30-70| MOD_QUEUE
    MOD_QUEUE -->|Moderator Approves| APPROVED

    APPROVED --> VEC
    VEC --> HNSW

    PARSER -->|Resume Vectors| HNSW
    HNSW --> RECOMMEND
    APPROVED --> SEARCH
    RECOMMEND --> APPLY
    SEARCH --> APPLY
```

---

## 🛠️ Technology Stack Overview

| Domain | Technology / Libraries |
|---|---|
| **Web Application & UI** | Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS v4, Radix UI primitives |
| **Design Concept** | KDE Plasma / Breeze Desktop inspired (clean structural borders, calm elevations, system gray with Breeze blue accents) |
| **Database & Persistence** | MongoDB (Mongoose, Indexed Collections, binary-serialized HNSW graph states) |
| **Scraping & Verification** | Python, FastAPI, Selenium, BeautifulSoup, Pydantic, Custom Risk Classifiers |
| **AI & Vector Processing** | Python, FastAPI, PyTorch, Hugging Face Transformers (`all-mpnet-base-v2`), Scikit-learn, HNSWlib |
| **Resume Extraction AI** | Custom ML Model on Hugging Face, OpenAI GPT-4o API, Google Gemini Flash API |
| **Authentication & Security** | JWT-based HTTP-only session cookies, bcrypt, role-based access control (RBAC), CSRF protection |

---

## 🚀 Running the Project Locally

### Prerequisites
- **Node.js**: v20+ and npm
- **Python**: v3.10+ (for background services)
- **MongoDB**: Local or MongoDB Atlas URI

### 1. Web Portal Setup
```bash
cd ifind
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to access the student portal, `/employer` for the employer portal, and `/moderator/login` for the moderator panel.

### 2. Environment Configuration
Create a `.env.local` inside the `ifind` directory:
```env
MONGODB_URI=mongodb+srv://...
JWT_SECRET=your-jwt-secret
EMP_JWT_SECRET=your-employer-jwt-secret
MOD_JWT_SECRET=your-moderator-jwt-secret
OPENAI_API_KEY=your-openai-key
GEMINI_API_KEY=your-gemini-key
INTERNSCRAPER_URL=http://localhost:8000
VECTORISER_URL=http://localhost:7860
```

---

---

# 🏗️ Architecture, deployment and wiring

This part is the technical map: every piece, how they are wired together, and what to change when a URL moves. Read [section 9](#9-wiring-reference-who-needs-what-from-whom) before changing any domain, key or deployment.

- [1. What is in this repo](#1-what-is-in-this-repo)
- [2. The big picture](#2-the-big-picture)
- [3. What happens on a request](#3-what-happens-on-a-request)
- [4. The data pipeline](#4-the-data-pipeline-scraping-moderation-recommendations)
- [5. The proxy (Cloudflare Worker)](#5-the-proxy-ifind-proxy)
- [6. Deployment pipeline: one push, six Vercel instances](#6-deployment-pipeline-one-push-six-vercel-instances)
- [7. Notifications and email](#7-notifications-and-email)
- [8. Working with the repos](#8-working-with-the-repos)
- [9. Wiring reference: who needs what from whom](#9-wiring-reference-who-needs-what-from-whom)

---

## 1. What is in this repo

Each folder is its own git repository, registered here as a submodule.

| Folder | What it is | Stack | Runs on |
|---|---|---|---|
| `ifind/` | The product: student, employer and moderator apps and their APIs | Next.js 16, React 19, MongoDB | **6 Vercel projects** (one per account) |
| `proxy-ifind/` | Public entry point: load balancer, rate limiter, quota guard, request logger | Cloudflare Worker (TypeScript) | Cloudflare, `ifind.internships.workers.dev` |
| `internScraper/` | Scrapes 7 job sites, validates, de-duplicates, scam-scores internships; also checks employer posts (`/process`) and re-runs one internship read-only for moderators (`/analyze`) | Python, FastAPI, Docker | Zoho Catalyst AppSail (`internScraper`) |
| `vectoriser/` | Encodes internships and resumes (TF-IDF + BERT), owns the HNSW graph, computes every student's recommendations | Python, FastAPI, Docker | Hugging Face Space |
| `resume-extractor-v3/` | Parses a resume PDF into structured data, no LLM at runtime | Python | 8 private Hugging Face Spaces (not deployed yet) |
| `proxy-resume-extractor/` | Load balancer in front of those 8 Spaces, one extraction per Space at a time | Cloudflare Worker | Not deployed yet |
| `resume-data/` | Offline tooling and gold data used to build the extractor | Python | Local only |

Per-service details (commands, endpoints, environment) are in each folder's README:

| Service | Public address | Key endpoints | Run locally |
|---|---|---|---|
| [ifind](ifind/README.md) | `https://ifind.internships.workers.dev` | `/user/*`, `/employer/*`, `/moderator/*`, `/api/*` | `npm run dev` (port 3000) |
| [proxy-ifind](proxy-ifind/README.md) | same as above | `GET /__proxy/health` | `npm run dev` |
| [internScraper](internScraper/README.md) | `https://internscraper.development.catalystappsail.in` | `/health`, `POST /scrape`, `GET /scrape/{id}`, `POST /process`, `POST /analyze`, `POST /telegram/webhook`, `/docs` | `uvicorn app:app --port 9001` |
| [vectoriser](vectoriser/README.md) | `https://seudoe-vectorisationresume.hf.space` | `/health`, `/encode-resume`, `/vectorize-hnsw`, `/vectorize-platform`, `/recommend-all`, `/search-internships`, `/rebuild-graph`, `/docs` | `uvicorn app:app --port 7860` |
| [resume-extractor-v3](resume-extractor-v3/README.md) | HF Spaces (not deployed yet) | `GET /health`, `POST /extract`, `/docs` | `uv run uvicorn rx3.api:app --port 7860` |
| [proxy-resume-extractor](proxy-resume-extractor/README.md) | not deployed | `POST /extract`, `GET /__proxy/health` | `npm run dev` |
| [resume-data](resume-data/README.md) | none | none | scripts only |

Extra documents: [PRODUCTION.md](PRODUCTION.md) (free-tier strategy and limits), `internScraper/pipeline-diagram.md` (every pipeline path), `ifind/docs/` (security, analytics, employer and student notes).

## 2. The big picture

```mermaid
flowchart TB
    USER["Browser<br/>students, employers, moderators"]

    subgraph CF["Cloudflare (account subdomain: internships)"]
        PX["ifind-proxy Worker<br/>ifind.internships.workers.dev<br/>load balance, rate limit, quota guard, logs"]
        RXP["proxy-resume-extractor Worker<br/>(not deployed yet)"]
    end

    subgraph VC["Vercel: the same ifind build, 6 projects"]
        V1["seudoe (canary)<br/>ifind-interns.vercel.app"]
        V2["ifind<br/>ifind-ifind.vercel.app"]
        V3["maharaj<br/>ifind-maharaj.vercel.app"]
        V4["usen<br/>ifind-usen.vercel.app"]
        V5["sam-wlh-ds<br/>ifind-sam-wlh-ds.vercel.app"]
        V6["vedrp<br/>ifind-vedrp.vercel.app"]
    end

    IS["internScraper<br/>Catalyst AppSail, FastAPI<br/>scrape, validate, scam score"]
    VEC["vectoriser<br/>HF Space, FastAPI<br/>encode, HNSW graph, recommend"]
    RX["resume-extractor-v3<br/>8 private HF Spaces<br/>(not deployed yet)"]
    DB[("MongoDB Atlas<br/>one database, shared by everything")]

    subgraph EXT["Third-party services used by ifind"]
        LI["LinkedIn OAuth"]
        BR["Brevo<br/>transactional email"]
        UP["Upstash Redis<br/>rate limits, analytics cache"]
        IK["ImageKit<br/>images"]
        AI["Gemini / OpenAI / Groq"]
        GA["Google Analytics 4"]
    end

    SITES["7 job sites"] -->|scrape| IS

    USER -->|HTTPS| PX
    PX -->|"least in flight,<br/>GET failover"| V1 & V2 & V3 & V4 & V5 & V6
    V1 & V2 & V3 & V4 & V5 & V6 <--> DB
    V1 & V2 & V3 & V4 & V5 & V6 -->|"INTERNSCRAPER_URL<br/>/process, /analyze<br/>header x-api-key"| IS
    V1 & V2 & V3 & V4 & V5 & V6 -->|"VECTORISER_URL<br/>vectorize, encode-resume, recommend-all"| VEC
    V1 & V2 & V3 & V4 & V5 & V6 -.->|"RESUME_EXTRACTOR_URL<br/>header x-proxy-secret"| RXP
    RXP -.-> RX
    IS -->|"VECTORISER_URL<br/>auto-approved internships"| VEC
    IS <--> DB
    VEC <--> DB
    V1 & V2 & V3 & V4 & V5 & V6 --> EXT
    USER -.->|"OAuth redirect"| LI
    LI -.->|"callback to the public host"| PX
```

Solid lines are live today, dashed lines are built but not deployed. Everything that is "the same ifind build" gets the **same** environment variables, which is why the secrets and the JWT keys must be identical on all six projects.

## 3. What happens on a request

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant W as ifind-proxy Worker
    participant V as Vercel origin (one of 6)
    participant D as MongoDB

    B->>W: POST /api/auth/login (Origin: the worker host)
    W->>W: rate limit per IP, daily quota, CSRF check (Origin host must equal worker host)
    W->>W: pick origin (least in flight, sticky via cookie ifind_o)
    W->>V: forward with Origin and Referer rewritten to the origin host<br/>x-forwarded-host, x-public-host, x-origin-secret
    V->>V: proxy.ts: size cap, auth guard, CSRF check
    V->>D: read and write
    V-->>W: response (cookies have no Domain, so they stay on the worker host)
    W-->>B: response (Location headers rewritten to the worker host)
```

Two facts explain almost every proxy bug seen so far:

1. **Vercel overwrites `x-forwarded-host`** with its own `*.vercel.app` host, so the app cannot tell which public host the user used. The worker therefore sends `x-public-host`, and `ifind/lib/publicOrigin.ts` trusts it only for hosts listed in `TRUSTED_PUBLIC_HOSTS`. Anything that builds an absolute URL for the browser (LinkedIn `redirect_uri`) must use `publicOrigin(request)`, never `request.nextUrl.origin`.
2. **Cross-site protection moved to the edge.** ifind's `proxy.ts` rejects a write whose `Origin` host differs from its own host. Behind the worker that would block every login, so the worker checks `Origin` against its own host first and then rewrites `Origin` to the origin's host.

## 4. The data pipeline: scraping, moderation, recommendations

```mermaid
flowchart LR
    SRC["7 job sites"] -->|scrape| IS["internScraper"]
    IS -->|"stores"| STG[("internships.mod-unvectorised<br/>staging")]
    IS -->|"clear cases:<br/>/vectorize-hnsw"| VEC["vectoriser"]
    STG -->|"grey band waits"| MOD["Moderator panel in ifind"]
    MOD -->|"approve: /vectorize-hnsw"| VEC
    EMP["Employer publishes"] -->|"/process"| IS
    IS -->|"verified company, clean score:<br/>/vectorize-platform"| VEC
    IS -->|"otherwise"| MOD
    MOD -->|"/analyze (read-only re-run)"| IS
    STU["Student resume or profile change"] -->|"/encode-resume"| VEC
    VEC -->|"HNSW graph + recommendedInternships"| DB[("MongoDB")]
    LIVE[("internships<br/>live scraped")] --- VEC
    PLAT[("internships.this-platform<br/>employer posts")] --- VEC
```

- **Three internship collections:** `internships` (live, scraped), `internships.mod-unvectorised` (scraped, waiting), `internships.this-platform` (employer posts).
- **ifind never computes recommendations.** It only asks the vectoriser to.
- **`/process` writes and vectorises; `/analyze` only reads.** The moderator Analyze tab and "Re-run pipeline" use `/analyze`.
- Without `INTERNSCRAPER_URL`, or when it fails, an employer post goes to a moderator instead of being auto-approved.

## 5. The proxy (`ifind-proxy`)

Source `proxy-ifind/src/index.ts`, config `proxy-ifind/wrangler.jsonc`. The worker name **is** the first part of its address: `name` + `.` + account subdomain + `.workers.dev`.

| Feature | Behaviour |
|---|---|
| Load balancing | Least in flight, random on ties, sticky to the origin that served the HTML (cookie `ifind_o`) because each Vercel project builds separate chunk hashes |
| Failover | GET only; a per-isolate circuit breaker opens after 3 failures for 30 s. A POST that hits a 500 is returned as is |
| Rate limit | Per IP; 120 per minute in general, 10 per minute on `login\|register\|upload\|chat\|career-assistant` (per isolate, so approximate) |
| Quota guard | Durable Object `Quota` counts forwards per day: above 25 000 low-priority paths are shed, above 32 000 everything except `login\|register\|apply` |
| Cache | Only `^/_next/static/` until the GET routes are audited |
| CSRF at the edge | `Origin` must equal the worker host; then `Origin` and `Referer` are rewritten for the origin |
| Headers sent to the origin | `x-request-id`, `x-forwarded-for/host/proto`, `x-public-host`, `x-origin-secret` (when `ORIGIN_SECRET` is set; **ifind does not check it yet**, so the `*.vercel.app` URLs can still be used directly) |
| Logs | One JSON line per request (geo, ASN, redacted headers, each attempt), visible in Cloudflare, Observability |
| Health | `GET /__proxy/health` lists origins, in-flight counts and breaker state |

Deploy: `cd proxy-ifind && npx wrangler deploy`. Log in to the right Cloudflare account first (`npx wrangler logout`, `npx wrangler login`), and make sure the account's workers.dev subdomain (Workers & Pages) is the one you expect. Secrets (`npx wrangler secret put ORIGIN_SECRET`) do not move between accounts.

## 6. Deployment pipeline: one push, six Vercel instances

```mermaid
flowchart TB
    subgraph LOCAL["Your machine, ifind/"]
        ENVL[".env.local<br/>every app variable"]
        ENVR[".env.repo<br/>VERCEL_TOKEN_*, VERCEL_ORG_ID_*,<br/>VERCEL_PROJECT_ID_*, GH_TOKEN"]
        PUSH["node scripts/push-repo-secrets.mjs"]
    end

    subgraph GH["GitHub: seudoe/ifind, Actions secrets"]
        SEC["18 VERCEL_* secrets<br/>+ ENV_LOCAL (whole .env.local, minus GH_TOKEN)"]
        WF["deploy-vercel.yaml<br/>on push to main, or workflow_dispatch"]
    end

    ENVL --> PUSH
    ENVR --> PUSH
    PUSH -->|"encrypts with the repo public key,<br/>PUT /actions/secrets/NAME"| SEC
    SEC --> WF
    WF --> CAN["Job 1: deploy-canary<br/>account seudoe"]
    CAN -->|"only if it succeeds"| REST["Job 2: deploy-rest, matrix of 5<br/>ifind, maharaj, usen, sam-wlh-ds, vedrp<br/>fail-fast off"]

    subgraph STEP["Each job, 3 steps"]
        S1["1. install pinned Vercel CLI"]
        S2["2. scripts/sync-vercel-env.sh<br/>every ENV_LOCAL line becomes a production env var<br/>(vercel env add --force), plus PROJECT_IDENTITY"]
        S3["3. vercel deploy --prod"]
    end
    CAN --> STEP
    REST --> STEP
    STEP --> VCL["6 live Vercel projects"]
    VCL --> PXY["ifind-proxy ORIGINS in wrangler.jsonc"]
```

**Normal flows**

| You want to | Do this |
|---|---|
| Ship code | `git push origin main` in `ifind/`; Actions deploys all six, canary first |
| Change an env value (any key in `.env.local`) | Edit `.env.local`, run `node scripts/push-repo-secrets.mjs`, then re-run the workflow without a code change: Actions, Deploy iFind to Vercel accounts, Run workflow (or `POST /repos/seudoe/ifind/actions/workflows/deploy-vercel.yaml/dispatches` with `{"ref":"main"}`) |
| Add a Vercel account | Create the project, `vercel link` for the ids, add three lines to `.env.repo` (`VERCEL_TOKEN_X`, `VERCEL_ORG_ID_X`, `VERCEL_PROJECT_ID_X`), add a matrix entry in `deploy-vercel.yaml`, add its `https://...vercel.app` to `ORIGINS` in `proxy-ifind/wrangler.jsonc`, push secrets, push code, redeploy the worker |
| Preview what would be pushed | `node scripts/push-repo-secrets.mjs --dry` |

**Facts to remember**

- `push-repo-secrets.mjs` needs `GH_TOKEN` (a PAT with "Secrets: write" on `seudoe/ifind`) in `.env.repo` or `.env`, and `npm i --no-save libsodium-wrappers`. It only pushes lines named `VERCEL*` from `.env.repo`; the `*_URL` lines in that file are notes and are not used. It never uploads `GH_TOKEN`.
- Secrets are 6 accounts x 3 (token, org id, project id) = **18**, plus `ENV_LOCAL` = **19**.
- `ENV_LOCAL` is one shared file: every Vercel project and your local machine use the same values. A value that must differ between local and production (see `NEXT_PUBLIC_APP_URL` below) needs a decision.
- `NEXT_PUBLIC_*` values are baked in at build time, so changing one needs a redeploy.
- **Production refuses public placeholder secrets.** `lib/secrets.ts` throws in production if `JWT_SECRET` or `MOD_JWT_SECRET` is a value that appears in git history, and the symptom is `Unable to sign in` (HTTP 500) on every origin. Generate new ones with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Changing them signs everyone out once.
- Vercel Hobby limits and the multi-account approach are explained in [PRODUCTION.md](PRODUCTION.md), including the terms-of-service risk.

## 7. Notifications and email

- Inboxes: `notifications.student`, `notifications.employer`, `notifications.moderator` (one document per person) and `notifications.company` (one document per company event, shown to every member from the day they joined).
- Priority: **critical** = inbox plus an email through Brevo; **normal** = inbox only. The table is `ifind/lib/email/priority.ts`.
- Email needs `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` (a sender or domain verified in Brevo). Without them nothing is sent. `BREVO_SANDBOX=true` accepts but does not deliver; `EMAIL_DISABLED=true` stops all sending.
- Links inside emails are built from `NEXT_PUBLIC_APP_URL`.

## 8. Working with the repos

Each folder is its own git repository: commit and push inside the folder first, then `git add <folder>` here to move this repo's pointer. Clone everything with `git clone --recurse-submodules https://github.com/seudoe/IPD-All.git`. This repo tracks only this README, `PRODUCTION.md`, `.gitmodules` and a combined `.gitignore`.

Known loose ends in `.gitmodules`: `proxy-resume-extractor` points at the `proxy-ifind` URL, and `resume-extractor-v3` and `resume-data` have incomplete Hugging Face URLs.

Deploy order after a pipeline change: vectoriser and internScraper first, then ifind.

---

## 9. Wiring reference: who needs what from whom

Use this section when a domain, a key or a service moves.

### 9.1 Public addresses (today)

| Thing | Address | Where it is defined |
|---|---|---|
| Public site (what users type) | `https://ifind.internships.workers.dev` | worker `name` in `proxy-ifind/wrangler.jsonc` + the Cloudflare account subdomain |
| Vercel origins | `https://ifind-interns`, `ifind-ifind`, `ifind-maharaj`, `ifind-usen`, `ifind-sam-wlh-ds`, `ifind-vedrp` `.vercel.app` | `ORIGINS` in `proxy-ifind/wrangler.jsonc` |
| internScraper | `https://internscraper.development.catalystappsail.in` (Catalyst AppSail) | `INTERNSCRAPER_URL` in ifind, vectoriser |
| vectoriser | `https://seudoe-vectorisationresume.hf.space` | `VECTORISER_URL` in ifind and internScraper |
| Resume extractor proxy | not deployed | `RESUME_EXTRACTOR_URL` in ifind |
| MongoDB | Atlas cluster | `MONGODB_URI` in ifind, internScraper, vectoriser (the Atlas network access list must allow Vercel, Catalyst (`0.0.0.0/0`) and Hugging Face) |

### 9.2 What each component needs from the others

| Component | Needs | Variable / setting | Must equal |
|---|---|---|---|
| **ifind** (Vercel) | internScraper address | `INTERNSCRAPER_URL` | the AppSail URL, no trailing slash and no `/health` |
| | internScraper shared secret | `INTERNSCRAPER_API_KEY` | same value in internScraper (sent as `x-api-key` on `/process` and `/analyze`) |
| | vectoriser address | `VECTORISER_URL` | the HF Space URL |
| | resume extractor address | `RESUME_EXTRACTOR_URL`, `RESUME_PROXY_SECRET` | the extractor proxy URL; secret equals `CLIENT_SECRET` in `proxy-resume-extractor` |
| | its own public address | `NEXT_PUBLIC_APP_URL` | the public site (email links, shareable internship links) |
| | hosts the proxy may speak for | `TRUSTED_PUBLIC_HOSTS` | the worker host, e.g. `ifind.internships.workers.dev` (no scheme) |
| | LinkedIn app | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`; `LINKEDIN_REDIRECT_URI` optional | leave `LINKEDIN_REDIRECT_URI` unset; if set it overrides the host and breaks every other host |
| | session keys | `JWT_SECRET`, `MOD_JWT_SECRET`, `EMP_JWT_SECRET` | identical on all 6 projects, random, not the placeholders from git history |
| | database | `MONGODB_URI` | same cluster as the other services |
| | email | `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | a verified sender in Brevo |
| | other providers | `UPSTASH_REDIS_REST_URL/TOKEN` (rate limits, analytics), `GA_*`, `NEXT_PUBLIC_GA_ID`, `IMAGEKIT_*`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY` | the provider dashboards |
| **proxy-ifind** (Cloudflare) | the list of origins | `ORIGINS` in `wrangler.jsonc` | the six `*.vercel.app` hosts; each must exist and be deployed |
| | origin lock (optional) | secret `ORIGIN_SECRET`, `ORIGIN_SECRET_HEADER` | ifind should check it (not implemented yet) |
| | its own name | `name` in `wrangler.jsonc` | decides the public host |
| **internScraper** (AppSail) | vectoriser address | `VECTORISER_URL` | the HF Space URL |
| | ifind's public domain(s) | `FIRST_PARTY_DOMAINS` | host of `NEXT_PUBLIC_APP_URL`, without scheme. If it is wrong, every employer post links to an "off-platform domain" and is sent to review |
| | browser origins allowed | `MAIN_URL` (CORS, comma separated) | the public site and the `*.vercel.app` origins if browsers call it directly (server calls from ifind are unaffected) |
| | shared secret | `INTERNSCRAPER_API_KEY` | same as ifind |
| | database, Cohere | `MONGODB_URI`, `COHERE_API_KEY` | |
| | Telegram intake | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_ALLOWED_USER_IDS` | the bot's webhook must be pointed at `<AppSail URL>/telegram/webhook` |
| **vectoriser** (HF Space) | CORS origins | `MAIN_PROJECT_URL` (ifind), `INTERNSCRAPER_URL` | public site, internScraper |
| | database | `MONGODB_URI` | |
| **proxy-resume-extractor** | the Spaces | `BACKENDS` (variable), `HF_TOKENS` (secret), `CLIENT_SECRET` (secret) | the 8 Space URLs and their tokens; `CLIENT_SECRET` equals `RESUME_PROXY_SECRET` in ifind |
| **resume-extractor-v3** (HF) | deploy credentials | GitHub secrets `HF_USER_1..8`, `HF_TOKEN_1..8`, variable `HF_SPACE` | one account per Space |
| **GitHub Actions** (`seudoe/ifind`) | Vercel credentials | 18 `VERCEL_*` secrets | one token, org id and project id per account |
| | app env | `ENV_LOCAL` secret | the contents of `ifind/.env.local` |
| **LinkedIn developer app** | redirect URLs | Auth tab, Authorized redirect URLs | one `https://<public host>/api/auth/linkedin/callback` per host users sign in from, plus `http://localhost:3000/api/auth/linkedin/callback` for dev |
| **Brevo** | sender | Senders, Domains and Dedicated IPs | the address in `BREVO_SENDER_EMAIL` |

### 9.3 The URL map: where each address is used

```mermaid
flowchart LR
    PUB["Public host<br/>ifind.internships.workers.dev"]
    PUB --- A["Worker name + account subdomain<br/>proxy-ifind/wrangler.jsonc"]
    PUB --- B["LinkedIn app redirect URL<br/>linkedin.com/developers"]
    PUB --- C["TRUSTED_PUBLIC_HOSTS<br/>ifind .env.local"]
    PUB --- D["NEXT_PUBLIC_APP_URL<br/>ifind .env.local"]
    PUB --- E["FIRST_PARTY_DOMAINS<br/>internScraper, AppSail"]
    PUB --- F["MAIN_URL<br/>internScraper, AppSail"]
    PUB --- G["MAIN_PROJECT_URL<br/>vectoriser, HF"]
    PUB --- H["Google Analytics data stream<br/>optional"]
    PUB --- I["Brevo sender domain<br/>only if email moves"]
```

### 9.4 Change checklists

**A. The public domain changes** (for example a custom domain, or a new workers.dev name)

1. **Cloudflare:** change `name` in `proxy-ifind/wrangler.jsonc` (workers.dev), or add the custom domain to the Worker (Workers & Pages, the Worker, Settings, Domains and Routes). Check the account's workers.dev subdomain. Run `npx wrangler deploy`.
2. **LinkedIn:** open <https://www.linkedin.com/developers/apps>, choose the app, **Auth** tab, **OAuth 2.0 settings**, **Authorized redirect URLs**, add `https://<new host>/api/auth/linkedin/callback`. Keep the old one until the move is done. Without this LinkedIn shows "Bummer, something went wrong".
3. **ifind `.env.local`:** set `TRUSTED_PUBLIC_HOSTS=<new host>` (a comma-separated list can hold the old and new host) and `NEXT_PUBLIC_APP_URL=https://<new host>`. Leave `LINKEDIN_REDIRECT_URI` unset.
4. **Push and redeploy ifind:** `node scripts/push-repo-secrets.mjs`, then run the workflow.
5. **internScraper (AppSail env):** `FIRST_PARTY_DOMAINS=<new host>`, `MAIN_URL` with the new origin.
6. **vectoriser (HF Space variables):** `MAIN_PROJECT_URL` with the new origin.
7. Optional: the Google Analytics stream URL; the Brevo sender domain if the email address changes.
8. Check: open `https://<new host>/__proxy/health`, sign in as a student, and press "Continue with LinkedIn".

Nothing in the ifind source code has the public host written in it; it is read from the variables above. The only code that knows a `*.vercel.app` host is `ORIGINS` in the worker config.

**B. A Vercel origin is added, removed or renamed**
`proxy-ifind/wrangler.jsonc` (`ORIGINS`), then `npx wrangler deploy`; `.github/workflows/deploy-vercel.yaml` matrix entry; three secrets in `.env.repo`, then `push-repo-secrets.mjs`.

**C. internScraper moves (new AppSail URL)**
`INTERNSCRAPER_URL` in ifind `.env.local` (push secrets, redeploy) and in the vectoriser; re-register the Telegram webhook; keep `INTERNSCRAPER_API_KEY` the same.

**D. The vectoriser moves (new HF Space URL)**
`VECTORISER_URL` in ifind `.env.local` (push secrets, redeploy) and in internScraper (AppSail env).

**E. The resume extractor goes live**
Deploy the Spaces (`resume-extractor-v3/.github/workflows/deploy-hf.yaml`), set `BACKENDS`, `HF_TOKENS`, `CLIENT_SECRET` on `proxy-resume-extractor` and deploy it, then set `RESUME_EXTRACTOR_URL` and `RESUME_PROXY_SECRET` in ifind `.env.local` and redeploy.

**F. A secret is rotated**
Change it in `.env.local`, push secrets, redeploy. For `JWT_SECRET`, `MOD_JWT_SECRET` and `EMP_JWT_SECRET`, all sessions end. For `INTERNSCRAPER_API_KEY`, change it in the AppSail environment at the same time.

### 9.5 Symptoms and causes

| Symptom | Cause | Fix |
|---|---|---|
| `Cross-site request blocked` on login through the worker | Origin host differs from the host Vercel sees | Worker must check and rewrite `Origin` (done in `proxy-ifind/src/index.ts`); redeploy the worker |
| `Unable to sign in` (500) on every origin | `JWT_SECRET` or `MOD_JWT_SECRET` is a placeholder from git history, production refuses it | New random secrets, push secrets, redeploy |
| `Unable to sign in` on one origin only | That Vercel project is missing env vars or was not deployed | Check its Vercel logs and the matrix in `deploy-vercel.yaml` |
| LinkedIn "Bummer, something went wrong" | `redirect_uri` is the `*.vercel.app` host, or the host is not registered in the LinkedIn app | Use `publicOrigin()`, set `TRUSTED_PUBLIC_HOSTS`, add the callback URL in LinkedIn |
| `429` right after many tests | The auth rate limit (Upstash, shared by all origins) | Wait a minute |
| Every employer post lands in moderator review | `FIRST_PARTY_DOMAINS` missing or wrong in internScraper | Set it to the public host |
| Emails link to `localhost:3000` | `NEXT_PUBLIC_APP_URL` in `ENV_LOCAL` is the local value | Set it to the public URL before relying on email (note that the same file is used locally) |
| Moderator "Re-run pipeline" fails | `INTERNSCRAPER_URL` unset, or internScraper has no `/analyze` yet | Deploy the current internScraper |
| A change to `.env.local` has no effect in production | Secrets were not pushed or the workflow was not re-run | `push-repo-secrets.mjs`, then run the workflow |
| Static assets 404 right after a deploy | Each Vercel project has its own chunk hashes | The `ifind_o` cookie keeps a browser on one origin; hard refresh |

### 9.6 Security notes

- `ifind/.env.local`, `ifind/.env.repo`, `internScraper/.env` and the other `.env` files hold real secrets and must never be committed. `internScraper/.env` also contains commented-out old credentials (a database password and an OpenAI key) that should be rotated and deleted.
- `ORIGIN_SECRET` is sent by the worker but not enforced by ifind, so the `*.vercel.app` URLs bypass the proxy's rate limits and quota guard.
- The GitHub PAT in `.env.repo` (`GH_TOKEN`) can write repo secrets; give it only "Secrets: write" on `seudoe/ifind`.

---

## 📄 License & Intellectual Property
Developed as an Integrated Project (IPD) at DJ Sanghvi College of Engineering. All rights reserved.
