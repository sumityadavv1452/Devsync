# DevSync

**AI-Powered Engineering Hub & Collaborative Development Platform**

DevSync unifies GitHub repository telemetry, Linear-style Kanban issue tracking, real-time team chat, and automated LLM pull-request reviews into a single dark-mode-first workspace.

- **Live Web App:** [https://devsync-web-psi.vercel.app](https://devsync-web-psi.vercel.app)
- **Live API & Swagger Docs:** [https://devsync-api-lilac.vercel.app/docs](https://devsync-api-lilac.vercel.app/docs)
- **Demo Workspace Login:** `alex@devsync.dev` / `DemoPassword123!`

---

## Architecture Overview

```mermaid
flowchart LR
    Client["Next.js Frontend\n(Vercel: devsync-web)"]
    API["FastAPI Serverless Backend\n(Vercel: devsync-api)"]
    DB[("Neon PostgreSQL\n(Pooled + Unpooled)")]
    GitHub["GitHub OAuth &\nWebhooks API"]
    LLM["Gemini / OpenAI\nPR Review Engine"]

    Client -- "REST API (HTTPS)" --> API
    Client -. "5s Smart Polling / WS" .-> API
    API -- "SQLAlchemy Async + NullPool" --> DB
    GitHub -- "OAuth & PR/Push Webhooks" --> API
    API -- "Diff & Security Analysis" --> LLM
```

---

## Core Features

- **GitHub Repository Sync & Webhooks:** One-click GitHub OAuth sign-in, repository linking, and HMAC-SHA256 verified webhook ingestion for pushes, commits, issues, and pull requests.
- **Kanban & Sprint Issue Tracking:** Drag-and-drop workflow across Backlog, To Do, In Progress, In Review, and Done with priority triage and assignee tracking.
- **AI Code & Pull Request Review:** Automated diff analysis generating quality scores, security vulnerability alerts, performance suggestions, and sprint velocity insights.
- **Real-Time Team Collaboration:** Project-scoped team messaging and live board synchronization with automatic tab-visibility-aware polling fallback for serverless environments.
- **Engineering Analytics:** Interactive sprint burndown, commit frequency, PR turnaround, and task distribution dashboards.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js (App Router), React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, Zustand |
| **Backend** | FastAPI, Python 3.12, SQLAlchemy 2.0 (Async), Pydantic v2, Alembic |
| **Database & Cache** | Neon Serverless PostgreSQL (`asyncpg` + `NullPool`), Upstash / Redis (optional with graceful fallback) |
| **Integrations** | GitHub OAuth 2.0 & Webhooks, Google Gemini / OpenAI SDK |
| **Deployment** | Vercel (Dual Serverless Monorepo: `devsync-web` + `devsync-api`) |

---

## Repository Structure

```plaintext
DevSync/
├── backend/
│   ├── alembic/                 # Database migrations (unpooled Neon connection)
│   ├── api/
│   │   └── index.py             # Vercel Python serverless entrypoint
│   ├── app/
│   │   ├── api/v1/              # REST endpoints (auth, projects, tasks, github, ai, messages, analytics)
│   │   ├── core/                # Config, asyncpg + NullPool database setup, security, Redis fallback
│   │   ├── models/              # SQLAlchemy ORM models
│   │   ├── schemas/             # Pydantic request/response schemas
│   │   ├── scripts/             # Demo workspace seeder (seed_demo.py)
│   │   └── services/            # AI PR review, GitHub webhook, and analytics services
│   ├── tests/                   # Pytest unit, integration, and E2E test suite
│   ├── requirements.txt
│   └── vercel.json
├── frontend/
│   ├── src/
│   │   ├── app/                 # Next.js App Router pages (landing, login, dashboard, projects)
│   │   ├── components/          # Kanban board, AI review drawer, chat, charts, UI primitives
│   │   ├── hooks/               # TanStack Query hooks & useProjectSocket polling fallback
│   │   └── lib/                 # Typed API client & auth utilities
│   └── package.json
├── .vercelignore
├── docker-compose.yml
└── README.md
```

---

## Local Development Setup

### 1. Clone the Repository

```bash
git clone https://github.com/sumityadavv1452/Devsync.git
cd Devsync
```

### 2. Backend Setup (`/backend`)

```bash
cd backend
python -m venv .venv

# Windows PowerShell
.\.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
```

Configure `DATABASE_URL`, `JWT_SECRET_KEY`, `GEMINI_API_KEY` (or `OPENAI_API_KEY`), and `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` in `backend/.env`, then run migrations and seed the demo data:

```bash
alembic upgrade head
python -m app.scripts.seed_demo
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend Setup (`/frontend`)

```bash
cd frontend
npm install
cp .env.example .env.local
```

Set `NEXT_PUBLIC_API_URL=http://localhost:8000` and `NEXT_PUBLIC_API_V1_URL=http://localhost:8000/api/v1` in `frontend/.env.local`, then start the dev server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Testing

```bash
# Backend unit, integration & E2E tests
cd backend
pytest tests -v

# Frontend typecheck & lint
cd frontend
npm run typecheck && npm run lint
```

---

## Production Deployment (Vercel + Neon)

- **Database:** Provision a Neon PostgreSQL project and configure `DATABASE_URL` (pooled `postgresql+asyncpg://...?ssl=require`) and `DATABASE_URL_UNPOOLED` (direct connection for Alembic migrations).
- **Backend (`devsync-api`):** Import the repository into Vercel with **Root Directory** set to `backend`, add `VERCEL=1` and your environment secrets, and deploy.
- **Frontend (`devsync-web`):** Import the repository into Vercel with **Root Directory** set to `frontend`, point `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_API_V1_URL` to your live backend domain, and deploy.
