# ClickUp Complete v2 — Unified Full-Stack Platform

A unified ClickUp marketing website and ClickUp 4.0 workspace application running together on a single **Next.js 15** server (`http://localhost:3000`), backed by **Supabase** (Auth, PostgreSQL, Row-Level Security, Realtime, Storage, `pgvector`) and a modular **100% TypeScript `@langchain/langgraph`** ClickUp Brain multi-agent system (`lib/ai/brain/`).

## Features

- **Unified Marketing Site & App:** 1,577 pre-gzipped `clickup.com` marketing routes served seamlessly via `middleware.ts` -> `/api/marketing-render/[[...slug]]` alongside `/login`, `/signup`, authenticated workspace routes, and session-safe logout back to `/`.
- **Workspace Hierarchy & Tasks:** Workspaces, Spaces, recursive Folders & Subfolders, Lists (clean task titles without inline `CU-` prefixes, timezone-safe Start/Due dates, and interactive `TimeEstimateControl` with human duration parsing & live rollups), Tasks (with TIML), Subtasks, Checklists, Comments, Attachments, Dependencies, Priorities, Tags, Custom Fields (formulas, rollups, voting, signature), and Reminders.
- **8+ Task Views:** List, Board, Calendar, Gantt (with baselines & critical path), Table (with interactive Estimate column & rollup footer), Timeline, Workload, Team, Map, Activity, Everything, and Embed views with saved views and filters.
- **Collaboration & Productivity Modules:** Upgraded ClickUp 4.0 Home (with Manage Cards drawer & Personal Notepad), Inbox (with cross-workspace Invitations & live Realtime `NotificationBell`), 3-Tier Multi-User RBAC (`Owner > Admin > Employee`) enforced across UI, Server Actions & Postgres RLS with tabbed People Hub & dual-role Workspace Switcher, 6-Tab My Tasks, Docs (TipTap + Yjs CRDT), Real-Time Chat & DMs, Enterprise Whiteboards (11 shapes incl. Hexagon, magnetic ports, 60fps smart connectors, templates, SVG/PNG/PDF export), Dashboards (Recharts + React Grid Layout), Connected Visual Automations (KPI strip, 12 live triggers, Space/Folder/List scope, AND/OR conditions, 11 chained actions, Dry-Run Preview, expandable Before/After Activity Log), Forms, Goals, Sprints, Timesheets, Planner, Teams (with Team Lead & role-gating), Clips, Meetings & SyncUps (live Realtime RSVPs, Edit/Reschedule/Cancel RBAC, collaborative notes, Action Item → Assigned Task conversion, multi-peer-safe SyncUp presence & in-room chat), Posts Team Communication Hub (Pinned Highlights, Category filters, Markdown composer + preview, Emoji reactions, threaded Realtime comments + `post_comment` Bell alerts, RBAC pinning), Artifacts File Gallery (KPI strip, Grid/Table views, signed thumbnails, instant direct downloads via `/api/artifacts/download`, native `TaskModal` popup overlay), Mind Maps, Sheets, Python-Powered Brain AI Skills Studio, Free-Only Upgrade Showcase, and ClickUp Brain Multi-Agent AI (`gemini-3.5-flash-lite` + multi-turn follow-up CRUD).
- **Design System & Security:** Light and Dark themes with 10 accent palettes and High Contrast mode (`styles/globals.css`), Global Command Center (`Ctrl+K`), responsive Desktop/Laptop/Mobile layouts, Supabase Realtime, private Storage buckets, and Postgres RLS policies across all 52 SQL migrations (`0001`–`0052`, incl. `pgvector` AI Knowledge RAG, Task Templates, Posts Reactions/Comments & Meetings RBAC).

## Tech Stack

- **Frontend:** Next.js 15 (App Router), React 18, TypeScript, Tailwind CSS 3, Lucide Icons, Radix UI, Motion, Sonner
- **State & Data:** TanStack React Query, TanStack React Table, React Hook Form, Yup, `date-fns`
- **Rich Modules:** TipTap + Yjs (Docs), Recharts + React Grid Layout (Dashboards), `@dnd-kit` (Drag & Drop), React Email + Nodemailer (`/api/send-email`)
- **Backend & Database:** Supabase (`@supabase/ssr`, `@supabase/supabase-js`, `pg`, PostgreSQL migrations `0001`–`0052`, `pgvector` RAG Knowledge Base, 3-tier Owner/Admin/Employee RLS, AI Brain Memory tables, Task Templates, Posts Reactions/Comments, Realtime, Storage)
- **AI Runtime:** Native **100% TypeScript `@langchain/langgraph` + `@langchain/core` + `@langchain/google-genai` + `zod`** multi-agent system (`lib/ai/brain/`) running directly inside Next.js API routes (single-shot Netlify OpenNext deploy — zero Python runtime required!) with true SSE streaming (`/api/ai/chat/stream`), live active model sync (`gemini-3.5-flash-lite` -> `gemini-2.5-flash-lite`), Zod primary structured extraction, Smart Context-Aware Scope Guardrail, anti-hallucination write grounding, natural-language date/Gantt scheduling (`?view=gantt`) with strict DB read-back & instant React Query cache invalidation, multi-turn active entity tracking, `gemini-embedding-001` 768-dim Supabase `pgvector` RAG (`npm run ai:ingest` via pure Node.js `scripts/ingest-knowledge.mjs`), and direct in-process RBAC-enforced Supabase tools
- **Testing & QA:** Jest, Testing Library, Playwright Core, Pixelmatch, `pngjs`

---

## Folder Architecture

```text
├── app/                     # Next.js 15 App Router entrypoints (thin route shells)
│   ├── (auth)/              # /login, /signup
│   ├── (workspace)/         # Authenticated shell layout + /[id]/* (37 hubs; Labs & Pulse removed) + /t/[taskId]
│   ├── api/                 # Route handlers (ai, marketing-render, send-email, v1, webhooks, mcp, cron, import)
│   ├── auth/                # /auth/{callback,confirm,error,logout}
│   ├── emails/              # React Email templates (`npm run email`)
│   ├── f/[token]/           # Public intake form submission
│   └── share/               # Public shared views (doc, dashboard, whiteboard, view)
├── components/
│   ├── ui/                  # Design-system primitives (Cu*, Skeleton, Button, Input, Loader)
│   ├── layout/              # AppRail, TopbarNav, Sidebar, RouteSidebars, SubNav, ShellStates
│   └── providers/           # Providers, ThemeProvider, DataProvider, FormProviders
├── features/                # Domain UI modules (auth, home, my-tasks, skills, automations, upgrade, tasks, views, docs, whiteboards, dashboards, sprints, suite, workspace-admin)
├── hooks/                   # Shared React Query & utility hooks
├── icons/                   # Icon registries
├── lib/                     # Pure services, Supabase queries, server actions (`lib/actions`), TypeScript LangGraph Brain (`lib/ai/brain/`), views/docs/whiteboards math
├── styles/globals.css       # Semantic --cu-* design tokens (Light/Dark, 10 accents, high contrast, print rules)
├── types/                   # Shared domain TypeScript interfaces (`auth`, `domain`, `home`, `navigation`)
├── marketing-pages/         # 1,577 pre-gzipped static marketing HTML routes
├── public/                  # Static marketing assets (`/assets/*`) & app media (`/images/app/*`, `/icons/app/*`)
├── scripts/                 # Build (`build.js`), low-disk trimmer (`prune-prod-nm.js`), Postgres migrations (`migrate.js`, `db.js`), live verify (`verify-supabase.js`)
├── supabase/migrations/     # 52 SQL migrations (`0001`–`0051` immutable + additive `0052_posts_meetings_and_brain_upgrades.sql`)
├── tests/                   # `unit/` (incl. `actions/`), `integration/`, `e2e/`, `visual-baselines/`
└── docs/                    # Architecture guide, refactor blueprint, feature parity audit & test evidence
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full developer onboarding guide and [docs/NETLIFY_DEPLOYMENT.md](docs/NETLIFY_DEPLOYMENT.md) for single-shot Netlify deployment instructions.

---

## Prerequisites

- **Node.js** 20+ and **npm**
- **Git**
- A **Supabase** project (with Email authentication enabled)

---

## 1. Clone the Repository

Use `--depth 1` for a shallow clone to keep disk usage as low as possible.

**Windows (PowerShell / CMD):**

```powershell
git clone -c core.longpaths=true --depth 1 https://github.com/MIbrahim-2004/Clickup_Complete_v2.git
cd Clickup_Complete_v2
```

**macOS / Linux:**

```bash
git clone --depth 1 https://github.com/MIbrahim-2004/Clickup_Complete_v2.git
cd Clickup_Complete_v2
```

---

## 2. Configure Environment Variables

Copy `.env.example` to `.env.local` (or `.env`) and fill in your credentials:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
DATABASE_URL=postgresql://postgres:your-password@db.your-project-ref.supabase.co:5432/postgres

# Optional (outbound invitation/notification emails via /api/send-email)
EMAIL_FROM=you@example.com
PASS=your-smtp-app-password

# Optional (live ClickUp Brain AI — native TypeScript LangGraph)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
```

In your Supabase Dashboard under **Authentication -> URL Configuration**, add these redirect URLs:

```text
http://localhost:3000/auth/callback
http://localhost:3000/auth/confirm
```

---

## 3. Install Dependencies & Apply Database Migrations

```bash
npm install
npm run db:migrate
npm run db:migrate:check
npm run ai:ingest   # Populate Supabase pgvector knowledge base (website + app docs)
```

---

## 4. Run in Low Disk Space Mode (Recommended)

For the smallest disk footprint while running locally or for demos (~581 MiB / ~609 MB total workspace):

```bash
npm run build:prod-slim
npm run start
```

Open **http://localhost:3000** in your browser.

- `npm run build:slim` compiles in memory-safe stages and deletes `.next/cache` (~620 MiB saved).
- `npm run build:prod-slim` runs `build:slim`, prunes dev-only packages (`npm prune --omit=dev`), and trims `@next/swc-*`, unused `@img/sharp-wasm32`, `date-fns/locale`, `.map`, and `.d.ts` files via `scripts/prune-prod-nm.js` while keeping `npm run start` and `npm run db:migrate:check` fully operational.
- Run `npm ci` anytime to cleanly restore all dev dependencies and type declarations for development, linting, typechecking, or testing.

---

## 5. Run in Development Mode

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

---

## Useful Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server on `http://localhost:3000` |
| `npm run build` | Memory-safe two-phase production build (`scripts/build.js`) |
| `npm run build:slim` | Production build + automatic removal of `.next/cache` |
| `npm run build:prod-slim` | Slim production build + dev prune + `scripts/prune-prod-nm.js` (~581 MiB footprint) |
| `npm run start` | Start the production server on `http://localhost:3000` |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Run ESLint checks (`next lint`) |
| `npm run test` | Run all Jest unit & integration tests |
| `npm run test:watch` | Run Jest in watch mode |
| `npm run test:integration` | Run integration test suite (`tests/integration/`) |
| `npm run test:e2e` | Run Playwright browser E2E suite (`tests/e2e/browser.cjs`) |
| `npm run email` | Preview React Email templates (`app/emails/`) |
| `npm run db:migrate` | Apply all 43 SQL migrations in `supabase/migrations/` |
| `npm run db:migrate:check` | Verify all 43 migrations match SHA-256 checksums in `public._migrations` |
| `npm run db:verify` | Run live Supabase Auth, RLS, CRUD & RPC verification (`scripts/verify-supabase.js`) |
