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

## 📄 License & Intellectual Property
Developed as an Integrated Project (IPD) at DJ Sanghvi College of Engineering. All rights reserved.
