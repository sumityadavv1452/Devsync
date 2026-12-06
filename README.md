# DevSync

AI-powered collaborative engineering platform combining GitHub repository tracking, Jira/Linear-style Kanban & bug management, real-time Redis Pub/Sub team chat, and AI-powered PR code reviews & sprint health analytics.

## System Architecture

```mermaid
flowchart LR
    Browser["Next.js 15 Frontend (Vercel)"] -->|"REST + JWT"| API["FastAPI Backend (Render)"]
    Browser <-->|"WebSockets (/api/v1/ws)"| API
    API -->|"SQLAlchemy Async"| PG[("PostgreSQL 16")]
    API <-->|"Pub/Sub, Presence, Rate Limit"| Redis[("Redis 7")]
    API <-->|"OAuth2, Repos, Diffs, Comments"| GitHub["GitHub REST API & Webhooks"]
    API -->|"Structured JSON Output"| LLM["Gemini / OpenAI API"]
```

## Monorepo Structure

```text
DevSync/
├── backend/
│   ├── alembic/                 # Database schema & performance index migrations
│   ├── app/
│   │   ├── api/v1/              # FastAPI REST & WebSocket routers (auth, tasks, github, ai, analytics, ws)
│   │   ├── core/                # Config, async DB engine, Redis cache, rate limiter, pooled HTTP client
│   │   ├── models/              # SQLAlchemy async ORM models (User, Team, Project, Task, Message, Notification, AIReview)
│   │   ├── schemas/             # Pydantic v2 request/response contracts
│   │   ├── scripts/             # Demo workspace seed CLI (`python -m app.scripts.seed_demo`)
│   │   ├── services/            # GitHub REST client, LLM code review engine, RBAC permissions, realtime helpers
│   │   ├── websockets/          # Redis Pub/Sub multi-worker WebSocket ConnectionManager
│   │   └── main.py              # FastAPI entrypoint, GZip & CORS middleware, exception handlers
│   ├── tests/                   # Async pytest integration & E2E test suite
│   ├── Dockerfile               # Production container running Alembic migrations + Uvicorn
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── app/                 # Next.js 15 App Router pages (landing, auth, analytics dashboard, project board/issues/code/chat)
│   │   ├── components/          # Shadcn UI primitives, Kanban board, AI review drawer, velocity charts, chat & notifications
│   │   ├── hooks/               # `useProjectSocket` (auto-reconnecting WS + optimistic cache) & backend warmup
│   │   ├── lib/                 # Typed Axios API clients & JWT refresh interceptors
│   │   ├── store/               # Zustand auth, UI, and realtime state stores
│   │   └── types/               # Strict TypeScript domain interfaces
│   ├── next.config.ts           # Lucide tree-shaking & backend origin rewrites
│   └── vercel.json              # Vercel build & security header configuration
├── docker-compose.yml           # Local PostgreSQL 16 + Redis 7 services
└── render.yaml                  # Render Blueprint (API + managed PostgreSQL + managed Redis)
```

- **`/frontend`**: Next.js (App Router), TypeScript, Tailwind CSS, Shadcn UI, Lucide Icons, Zustand, TanStack Query, `@dnd-kit/core`.
- **`/backend`**: Python 3.11+, FastAPI, SQLAlchemy (async), Alembic, Pydantic v2, Uvicorn, Redis Pub/Sub, `openai` SDK.
- **`docker-compose.yml`**: Local PostgreSQL 16 and Redis 7 with persistent volumes and healthchecks.
- **`render.yaml` & `backend/Dockerfile`**: Render deployment blueprint for API + PostgreSQL + Redis.
- **`frontend/vercel.json`**: Vercel frontend configuration.

---

## Local Development Setup

### 1. Start PostgreSQL and Redis
```bash
docker compose up -d
```

### 2. Configure & Run Backend
```bash
cd backend
cp .env.example .env
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head

# Optional: populate a realistic demo workspace (alex@devsync.dev / DemoPassword123!)
python -m app.scripts.seed_demo

uvicorn app.main:app --reload --port 8000
```

### 3. Configure & Run Frontend
```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the application and [http://localhost:8000/docs](http://localhost:8000/docs) for OpenAPI docs.

---

## GitHub OAuth & Webhook Setup

1. Go to **GitHub Developer Settings → OAuth Apps → New OAuth App**.
2. Set:
   - **Homepage URL**: `http://localhost:3000` (or your Vercel URL in production)
   - **Authorization callback URL**: `http://localhost:8000/api/v1/auth/github/callback` (or `https://<your-render-service>.onrender.com/api/v1/auth/github/callback`)
3. Copy **Client ID** and **Client Secret** into `backend/.env` (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`).
4. For local webhook testing (`POST /api/v1/webhooks/github`), expose port `8000` via ngrok/Cloudflare Tunnel and set `BACKEND_PUBLIC_URL` in `backend/.env` before linking a repository.

---

## Production Deployment (Render + Vercel)

### Backend on Render
1. Push this repository to GitHub.
2. In Render, click **New → Blueprint** and select the repo (`render.yaml` provisions `devsync-api`, `devsync-db`, and `devsync-redis` automatically).
3. Configure the prompted secret environment variables:
   - `FRONTEND_URL`: `https://your-app.vercel.app`
   - `BACKEND_CORS_ORIGINS`: `["https://your-app.vercel.app"]`
   - `BACKEND_PUBLIC_URL`: `https://devsync-api.onrender.com`
   - `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`
   - `GEMINI_API_KEY` (or `OPENAI_API_KEY` + `OPENAI_BASE_URL`) and `AI_MODEL`
4. `backend/Dockerfile` automatically runs `alembic upgrade head` before starting `uvicorn`.

### Frontend on Vercel
1. Import the repository in Vercel and set the **Root Directory** to `frontend`.
2. Add Environment Variables:
   - `NEXT_PUBLIC_API_URL`: `https://devsync-api.onrender.com`
   - `NEXT_PUBLIC_API_V1_URL`: `https://devsync-api.onrender.com/api/v1`
   - `NEXT_PUBLIC_WS_URL`: `wss://devsync-api.onrender.com`
   - `NEXT_PUBLIC_GITHUB_CLIENT_ID`: your GitHub OAuth Client ID
   - `BACKEND_API_ORIGIN` (optional, for Next.js API rewrites): `https://devsync-api.onrender.com`
3. Deploy — `frontend/vercel.json` configures Next.js build and security headers automatically.
