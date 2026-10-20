# IPD

Parent repo for the iFind platform. It holds four independent repos, each with its own history and deployment:

| Folder | What it is | Stack | Deployed on |
|---|---|---|---|
| `ifind/` | Main product: student, employer and moderator apps and their APIs | Next.js 16, MongoDB | Vercel |
| `internScraper/` | Scrapes 7 sources, validates, dedupes and scam-scores internships (also scores employer posts) | Python, FastAPI | Render |
| `vectoriser/` | Encodes internships and resumes (TF-IDF + BERT), owns the HNSW graph and all student recommendations | Python, FastAPI | Hugging Face Space |
| `proxy-ifind/` | Gateway in front of ifind: load balancing across the Vercel accounts, rate limiting, quota guard, request logging | Cloudflare Worker (TypeScript) | Cloudflare (`ifind-proxy.seudoe.workers.dev`) |

All three share one MongoDB (`MONGODB_URI`). The resume extractor (`resume-extractor-v3`) is a separate service, not part of this repo yet (its models are ~7 GB).

## How they connect

```mermaid
flowchart LR
    subgraph IF["ifind (Vercel)"]
        STU["Student app"]
        EMP["Employer app"]
        MOD["Moderator panel / admin"]
    end
    IS["internScraper (Render)<br/>scrape, validate, scam score"]
    VEC["vectoriser (HF Space)<br/>encode, HNSW graph, recommend"]
    DB[("MongoDB<br/>internships, internships.this-platform,<br/>users, applications, notifications, graph")]
    EXT["resume-extractor<br/>(separate, optional)"]

    SRC["7 job sites"] -->|scrape| IS
    IS -->|"auto-approved: /vectorize-hnsw"| VEC
    EMP -->|"publish: /process"| IS
    IS -->|"auto-approved employer post: /vectorize-platform"| VEC
    MOD -->|"moderator approves: /vectorize-hnsw, /vectorize-platform"| VEC
    MOD -->|"admin refresh: /recommend-all"| VEC
    STU -->|"resume / profile change: /encode-resume"| VEC
    STU -.->|"parse resume (RESUME_EXTRACTOR_URL)"| EXT

    IF <--> DB
    IS <--> DB
    VEC <--> DB
```

- **Scraped internships:** internScraper stores them in `internships.mod-unvectorised`. Clear ones are sent to the vectoriser by internScraper; the rest wait for a moderator in ifind, which sends them on approval.
- **Employer posts:** ifind saves the post, then asks internScraper to check it (`/process`). A verified company with a clean score is sent to the vectoriser by internScraper; anything else waits for a moderator.
- **Recommendations:** the vectoriser adds each new internship to the HNSW graph, then runs every student through the graph and saves `recommendedInternships` on the student. A resume or profile change runs just that student. ifind never computes recommendations, it only triggers the vectoriser.
- Details of every path: `internScraper/pipeline-diagram.md`.

## Service URLs (environment variables, nothing hardcoded)

| Service | Variable | Meaning |
|---|---|---|
| ifind | `INTERNSCRAPER_URL`, `VECTORISER_URL`, `RESUME_EXTRACTOR_URL` | where to call the other services |
| internScraper | `VECTORISER_URL`, `MAIN_URL` | vectoriser to call; ifind origin(s) allowed by CORS |
| vectoriser | `MAIN_PROJECT_URL`, `INTERNSCRAPER_URL` | origins allowed by CORS |
| all | `MONGODB_URI` | shared database |

Production strategy (free-tier limits, Vercel accounts, proxies, architecture diagram): [PRODUCTION.md](PRODUCTION.md). ifind deploys to several Vercel accounts through `ifind/.github/workflows/deploy-vercel.yaml`; users reach it through `proxy-ifind`.

Deploy order after a pipeline change: vectoriser and internScraper first, then ifind.

## Working with the repos

Each folder is its own git repository and is registered here as a submodule (see `.gitmodules`): commit and push inside the folder first, then run `git add <folder>` here to move this repo's pointer. Clone everything with `git clone --recurse-submodules https://github.com/seudoe/IPD-All.git`. 

If cloned without `--recurse-submodules`, initialize them anytime:
```bash
git submodule update --init --recursive
```

This repo itself tracks only this README, `PRODUCTION.md`, `.gitmodules` and the combined `.gitignore` (every pattern from the repos, prefixed with `**/`).

### Frontend (`ifind/`) Local Setup
Ok Ok Ok
To run the Next.js frontend locally:
```bash
cd ifind
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to view the student portal, `/employer` for the employer portal, and `/moderator` for the moderation dashboard.

