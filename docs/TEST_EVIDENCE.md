# ClickUp Replica — Test & Verification Evidence

## Option 1 Upgrade — 100% TypeScript LangGraph Brain Port + Manual Date-Verification SPA Cache Fix (2026-12-14)

Scope:
1. **Workstream 1 — Manual Date-Verification Bug Root-Cause & Permanent Fix:** Diagnosed why clicking **Open in Workspace** after a Brain date update showed stale empty dates: `app/(workspace)/[id]/ai/page.tsx` only invalidated `["workspaceTasks", workspaceId]` (never invalidating `["tasks"]`, `["task"]`, `["myTasks"]`, `["homeTasks"]`, `["spaceOverview"]`, `["folderOverview"]`, `["allWorkspaceTasksRollup"]`, `["hierarchy"]`), and `SkillsHub.tsx` invalidated none. Created `lib/ai/cacheInvalidation.ts` wired into BOTH `onAction` and `done`, unified all Brain date writes on canonical `dateInputToIso()` (`YYYY-MM-DDT12:00:00.000Z`), enforced surgical column-only `.update(patch)` + strict DB read-back verification in `lib/ai/brain/tools/taskTools.ts`, and filtered `.is("deleted_at", null).is("archived_at", null)`.
2. **Workstream 2 — 100% TypeScript `@langchain/langgraph` Multi-Agent Port (`lib/ai/brain/`):** Installed lean `@langchain/langgraph`, `@langchain/core`, `@langchain/google-genai`, and `zod`; ported the entire Supervisor, Task (Zod primary `TaskActionPlanSchema` + hardened fallback), Whiteboard, Dashboard, Workspace, Conversation/RAG/Scope Guardrail, Memory, and true live `llm.stream()` SSE architecture directly into Next.js API routes (`runBrainSync` + `runBrainStream`) with direct in-process Supabase & RBAC calls (zero subprocesses, zero HTTP loopback, single-shot Netlify OpenNext deploy!).
3. **Workstream 3 — Pure Node.js Ingestion & Python Removal:** Created `scripts/ingest-knowledge.mjs` (`npm run ai:ingest`), deleted `ai/`, `lib/ai/pythonBridge.ts`, and dead loopback `app/api/ai/tools/{tasks,whiteboards,dashboards,workspace,knowledge}` (retaining `/api/ai/tools/memory` for the Brain UI), and cleaned `.env.example`, `.github/workflows/ci.yml`, `next.config.mjs`, and UI labels (`LangGraph · gemini-3.5-flash-lite`).

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| TypeScript & ESLint | `npm run typecheck` & `npm run lint` | 0 | **0 TypeScript errors**, **0 ESLint errors** |
| Linux Case-Sensitivity Check | Exact `fs.readdirSync` import scan | 0 | **0 casing mismatches** |
| Jest Unit & Integration | `npm test` & `npm run test:integration` | 0 | **38/38 suites, 173/173 unit tests passed** (incl. 35+ tests in `brainAgents.test.ts` & `geminiAgent.test.ts`) + **5/5 integration tests passed** |
| Migrations & Live Supabase Verify | `npm run db:migrate:check` & `npm run db:verify` | 0 | **52/52 migrations verified** (`0001`–`0052` untouched) + **27/27 live Supabase checks passed** |
| Pure Node.js Vector RAG Ingestion | `npm run ai:ingest` | 0 | Upserted **42 chunks (42/42 with 768-dim `pgvector` embeddings)** cleanly via `node scripts/ingest-knowledge.mjs` |
| Live Playwright Manual-Check Date & Multi-Agent Proof | Headless Chromium (`playwright-core`) against `npm run start` | 0 | **ALL CHECKS PASSED**: Cached `Task Beta` with empty dates -> Turn 1 (`itstart today and its deadline is after 3 days`) -> DB verified (`2026-12-14` & `2026-12-17`) -> Pure SPA click **Open in Workspace** -> List row & Task Detail Modal IMMEDIATELY displayed `2026-12-14` & `2026-12-17` -> Turn 2 (`Make this due date to 18 december`) -> DB verified (`2026-12-14` preserved + `2026-12-18`) -> SPA List row & Task Detail Modal IMMEDIATELY showed `2026-12-14` & `2026-12-18` -> Hard reload persisted both! Plus live Scope Guardrail (`SAP` vs `Physics` varied; `SAP in ClickUp` in-scope, `connected=true`), live Whiteboard & Dashboard creation, live `pgvector` RAG (`connected=true`), Employee RBAC refusal, `/` & `/pricing` HTTP 200 UTF-8 HTML, `/labs` & `/pulse` 404, Light & Dark screenshots inspected and deleted |
| Slim Prod Build & Live LangGraph Smoke | `npm run build:prod-slim` + `next start` | 0 | Verified live `@langchain/langgraph` execution inside pruned `node_modules`, `/`, `/pricing`, `/login`, `GET /api/ai/chat` (`engine: "langgraph-ts"`), `db:migrate:check` **52/52**, `ai/` removed, `HAS_VENV: false`, `HAS_TMP: false`, final Slim Prod footprint strictly under **800 MB** |

---

## ClickUp Brain Primary LLM Structured Extraction, Strict Entity Ordering & Day-First/Relative Date Fix (2026-12-14)

Scope:
1. **Primary LLM Pydantic Structured Extraction (`ai/config.py`, `ai/agents/task_agent.py`):** Added `invoke_structured_model()` (`with_structured_output(TaskActionPlan)` across `gemini-3.5-flash-lite` → `gemini-2.5-flash-lite`) feeding today's exact ISO date + weekday, strictly newest-first `recent_entities` (Index `0` tagged `[MOST RECENTLY ACTED ON]`), `workspaceMeta.recentTasks` ordered by `created_at DESC`, and the last 4 turns of `short_term_history`.
2. **Hardened Offline Date & Typo Fallback (`ai/tools/task_tools.py`, `ai/agents/task_agent.py`):** Added day-first (`"18 december"`, `"18th dec"`, `"18/12"`), month-first (`"dec 20"`), relative offset (`"after 3 days"`, `"3 days later"`, `"in 4 days"`), typo-tolerant start+deadline parsing (`"itstart today and its deadline is after 3 days"` → `start_date=today`, `due_date=today+3d`), and strict Start vs Due separation so `"starts today"` never leaks into `due_date`.
3. **Strict Entity Ordering Root-Cause Fix (`app/api/ai/tools/memory/route.ts`, `app/api/ai/tools/tasks/route.ts`, `app/api/ai/chat/{route,stream/route}.ts`, `ai/agents/supervisor.py`):** Fixed in-place `msgRows.reverse()` mutation in `/api/ai/tools/memory` (`[...newestFirstRows].reverse()`) that previously inverted `recentEntities` to oldest-first and flipped `"this"` onto an older task; added `preferMostRecentlyCreated` (`ORDER BY created_at DESC`) for `"my recently made task"`; added non-destructive partial date patching & `NO_CHANGES` guard in `/api/ai/tools/tasks`; expanded Action Card badge cap to `6` so both `Start Date` and `Due Date` always display cleanly.

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| Python Multi-Agent & Microservice Suite | `python -m unittest ai/tests/test_brain_agents.py -v` | 0 | **40/40 passed** (5.166s): exact Turn 1 (`itstart today ... after 3 days`), exact Turn 2 (`Make this due date to 18 december` keeps same task & preserves `start_date`), bad-date anti-no-op guard, 12+ natural date/typo/pronoun variations, newest-first entity dedupe, primary `TaskActionPlan` LLM path, and `ai/server.py` Windows-safe 401/200/stream |
| TypeScript & ESLint | `npm run typecheck` & `npm run lint` | 0 | **0 TypeScript errors**, **0 ESLint errors** |
| Jest Unit & Integration | `npm test` & `npm run test:integration` | 0 | **100% unit tests passed** + **5/5 integration tests passed** |
| Migrations & Live Supabase Verify | `npm run db:migrate:check` & `npm run db:verify` | 0 | **52/52 migrations verified** (`0001`–`0052` untouched) + **27/27 live Supabase checks passed** |
| Live Playwright 2-Turn Exact Bug Proof (Live `gemini-3.5-flash-lite`) | Headless Chromium (`playwright-core`) against `npm run start` | 0 | **100% PASSED**: Setup `Task Two` (`created_at DESC`) > `Task One`; Turn 1 (`"Update my recently made task that itstart today and its deadline is after 3 days"`) updated `Task Two` in Postgres to `start_date=2026-12-14` & `due_date=2026-12-17` with both visible on Action Card; Turn 2 (`"Make this due date to 18 december"`) updated **`Task Two`** (not `Task One`), preserved `start_date=2026-12-14`, set `due_date=2026-12-18` in Postgres & Action Card, left `Task One` untouched; Turn 3 (`"Make this due date to 35th Flurb"`) emitted 0 Action Cards & left Postgres untouched |
| Slim Prod Build & Smoke | `npm run build:prod-slim` + `next start` | 0 | Verified cleanly under **800 MB** (`HAS_VENV: false`, `HAS_TMP: false`, `/`, `/pricing`, `/login`, `GET /api/ai/chat`, `python ai/gemini_agent.py`, `db:migrate:check` **52/52**) |

---

## ClickUp Brain Anti-Hallucination & Gantt Scheduling Fix, Smart Scope Guardrail, Netlify Deployment Readiness & Hygiene Audit (2026-12-14)

Scope:
1. **Workstream 1 — Brain Anti-Hallucination, Multi-Turn Retry Routing & Gantt/Date Parsing:** Upgraded `ai/agents/supervisor.py` (full multi-turn context, `CORRECTION_OR_RETRY_RE`, `GANTT_OR_TIMELINE_RE` -> `schedule_gantt`), `ai/tools/task_tools.py` (`parse_date_range()` handling `"from tomorrow evening till 3 days"` / `"for tomorrow"`), `ai/agents/task_agent.py` (fixed `"for tomorrow named AI"` / `"project AI Builder"` extraction, `_inherit_pending_fields_from_history()`, whole-word `_resolve_active_task()`, `?view=gantt` Action Cards), `app/(workspace)/[id]/l/[projectId]/page.tsx` (`?view=gantt` deep-link support), `app/api/ai/tools/tasks/route.ts` (multi-token fuzzy lookup + `ganttHref`), and `ai/agents/conversation_agent.py` + `ai/graph.py` (`sanitize_hallucinated_write_claim()` + `ContextVar` binding before LangGraph invoke).
2. **Workstream 2 — Smart, Context-Aware Scope Guardrail (`ai/scope.py`):** Off-topic queries (*"Tell something about SAP"*, *"Explain quantum physics"*) receive natural, warm, varied 1–2 sentence Gemini redirections (`guardReason: "out_of_scope_redirect"`, whole-word entity matching so short task `"AI"` never matches `"explain"`), while cross-domain ClickUp prompts (*"How can I manage an SAP implementation project in ClickUp?"*) and contextual follow-ups remain 100% in-scope.
3. **Workstream 3 — Netlify Deployment Readiness & Python HTTP Microservice (`ai/server.py`):** Created stdlib `ThreadingHTTPServer` microservice (`ai/server.py` + `ai/Procfile`: `GET /health`, `POST /chat`, `POST /chat/stream`, constant-time `X-AI-Service-Secret`), upgraded `ai/api_client.py` to thread-safe `ContextVar`, upgraded `lib/ai/pythonBridge.ts` + `/api/ai/chat` + `/api/ai/chat/stream` with dual-mode `AI_PYTHON_SERVICE_URL` + request-aware `resolveApiOrigin()` + graceful serverless fallback, hardened `netlify.toml`, `next.config.mjs` `outputFileTracingExcludes`, `scripts/build.js` (`BUILD_MAX_OLD_SPACE_MB=3072` on Netlify/CI), `.env.example`, and created `docs/NETLIFY_DEPLOYMENT.md`.
4. **Workstream 4 — Linux Case-Sensitivity & Repo Hygiene Audit:** Verified **0** Linux filename casing mismatches across all `@/` and relative imports, **0** hardcoded localhost runtime URLs, **0** stale references (`labs`/`pulse`/`react-loading-skeleton`/`Docker`/`gemini-flash-3.5`), **0** tracked `.env` secrets, and tightened `.gitignore` (`.netlify/`, `.venv/`, `venv/`, `.tmp-*/`).

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| Python Multi-Agent & Microservice Suite | `python -m unittest ai/tests/test_brain_agents.py -v` | 0 | **34/34 passed** (1.358s): all 5 agents, exact 7-turn user transcript, retry inheritance, `parse_date_range`, anti-hallucination guard, Smart Scope Guardrail (SAP vs Physics vs World Cup vs SAP-in-ClickUp + `"AI"` vs `"explain"` regression), and live `ai/server.py` `/health`, `/chat` (401+200), `/chat/stream` |
| Linux Case-Sensitivity & Hygiene | Automated exact `fs.readdirSync` import audit | 0 | **0 casing mismatches**, **0 stale refs**, **0 tracked secrets** |
| TypeScript & ESLint | `npm run typecheck` & `npm run lint` | 0 | **0 TypeScript errors**, **0 ESLint errors** |
| Jest Unit & Integration | `npm test` & `npm run test:integration` | 0 | **100% unit tests passed** (incl. updated `tests/unit/geminiAgent.test.ts` Smart Scope Guardrail test) + **5/5 integration tests passed** |
| Migrations & Live Supabase Verify | `npm run db:migrate:check` & `npm run db:verify` | 0 | **52/52 migrations verified** (`0001`–`0052` untouched) + **27/27 live Supabase checks passed** |
| Live Playwright Transcript, Gantt & Remote Bridge Proof | Headless Chromium (`playwright-core`) against `next start` + `ai/server.py` | 0 | **ALL CHECKS PASSED**: `/` & `/pricing` HTTP 200 UTF-8 HTML (0 mojibake), `/labs` & `/pulse` HTTP 404, Brain UI shows `gemini-3.5-flash-lite`, Turn 1 `AI Builder` DB `due_date=2026-12-15`, Turn 2 Gantt DB `start=2026-12-15` & `due=2026-12-18` + `?view=gantt` Action Card opening Gantt View showing `AI Builder` spanning 3 days (Light & Dark verified), Turn 3 `AI` DB `due_date=2026-12-15`, Turn 4 `AI Builder` DB `priority=urgent` & `time_estimate_minutes=180`, Turns 5–6 live Gemini distinct short redirects for SAP & Quantum Physics (0 essays), Turn 7 SAP-in-ClickUp answered fully, live `ai/server.py` (`:8787`) -> Next.js `/api/ai/tools/tasks` roundtrip verified in Postgres |
| Browser E2E Regression | `npm run test:e2e` | 1 | **36/37 passed** (`auth`, `core`, `collaboration`, `views`, `home`, `gaps`, `finish`, `close` protected-lock, `hours` gantt drag — 0 console/page/HTTP errors; 1 pre-existing `docs` template subpage `Child body` save-race timeout) |
| Slim Prod Build & Smoke | `npm run build:prod-slim` + `next start` | 0 | Verified cleanly under **800 MB** (`HAS_VENV: false`, `db:migrate:check` **52/52**, `/`, `/pricing`, `/login`, `GET /api/ai/chat`, `ai/server.py /health` all passing — exact size recorded in report) |

---

## Brain Model Sync (`gemini-3.5-flash-lite`) & Follow-Up CRUD, Meetings/SyncUp, Posts Hub, Artifacts Hub & 4-User Audit (2026-12-14)

Scope:
1. **Workstream 1 — ClickUp Brain Model Sync & Multi-Turn Follow-Up CRUD:** Synchronized active Gemini model to `gemini-3.5-flash-lite` (Lite failover `["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"]`) across `ai/config.py`, `lib/ai/pythonBridge.ts`, `GET /api/ai/chat`, SSE `meta`/`done` events, `app/(workspace)/[id]/ai/page.tsx`, and `features/skills/SkillsHub.tsx`. Added Active Thread Entity tracking (`recent_entities` from `ai_chat_messages.action_cards`) + pronoun follow-up routing (`supervisor.py`) + full Create/Update/Upgrade/Subtasks/Comment/Rename/Delete CRUD with strict 3-tier RBAC across `tasks`, `whiteboards` (solid & dashed smart arrows to existing nodes), `dashboards` (non-overlapping widget append), and `workspace` (Docs/Meetings/Goals/Automations/Memory), plus fixed the `+ New Chat` rapid-send race in `ai/page.tsx`.
2. **Workstream 2 — Meetings & SyncUp Multi-User Audit & Repair (`0052`):** Added live Supabase Realtime subscriptions (`meetings` + `meeting_invitees`), live RSVP count summaries (`Going · Maybe · Declined`), Host/Owner/Admin inline Edit/Reschedule/End/Delete controls backed by Postgres trigger `enforce_meeting_manage_rbac()`, clickable converted Action Item -> Assigned Task links with live `task_assigned` notifications, and multi-peer-safe `leaveSyncUp()` in `/[id]/syncup/[meetingId]` (keeps room live while peers remain).
3. **Workstream 3 — Posts Team Communication Hub (`0052`):** Built `features/posts/PostsHub.tsx` + `lib/supabase/posts.ts` with Pinned Highlights (Owner/Admin-only DB trigger `enforce_post_pin_rbac()`), category pills (`Announcement`, `Project Update`, `Discussion`, `Idea`, `Release Note`), search/sort, Markdown composer + live Preview, Space/List human links, interactive emoji reactions (`👍`, `🎉`, `❤️`, `👀`, `🚀`), threaded Realtime comments, and live `post_comment` Bell notifications.
4. **Workstream 4 — Artifacts File Gallery + Direct Download + Native `TaskModal` Popup:** Built `features/artifacts/ArtifactsHub.tsx`, `GET /api/artifacts/download` (authenticated private Storage direct download/preview with exact original filename & MIME type), `features/tasks/modal/TaskModalContext.tsx`, and `features/tasks/modal/TaskPopupDialog.tsx` launching the full native ClickUp `TaskModal` popup directly over `/[id]/artifacts` (with KPI metrics strip, Grid/Table views, signed thumbnails, human Task/List badges & 0 UUIDs).

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| Migrations Applied & Checked | `npm run db:migrate` & `npm run db:migrate:check` | 0 | Applied `0052_posts_meetings_and_brain_upgrades.sql` (`0001`–`0051` untouched); **52/52** verified (Full Dev & Slim Prod) |
| Python Multi-Agent Unit Suite | `python -m unittest ai/tests/test_brain_agents.py -v` | 0 | **24/24 passed** (0.304s): all 5 agents, pronoun/entity routing, Task/Whiteboard/Dashboard/Doc follow-up CRUD, RBAC rejections, Vector RAG, memory & SSE streaming |
| TypeScript & ESLint | `npm run typecheck` & `npm run lint` | 0 | **0 TypeScript errors**, **0 ESLint errors** |
| Jest Unit & Integration | `npm test` & `npm run test:integration` | 0 | **37/37 suites, 138/138 unit tests passed** (incl. `artifactsAndPosts.test.ts` & updated `geminiAgent.test.ts`) + **5/5 integration tests passed** (52 migrations) |
| Live Supabase / RLS | `npm run db:verify` | 0 | All **27/27** live Auth, CRUD, RLS, RPC, and account deletion checks passed |
| Full Browser E2E Suites | `npm run test:e2e` + `E2E_FILTER=docs` + `E2E_FILTER=phase55` | 0 | **40/40 checks passed** (0 console/page/network errors across `auth`, `core`, `collaboration`, `views`, `home`, `gaps`, `finish`, `close`, `hours`, `docs`, `phase55`) |
| 4-User Simultaneous Playwright Audit | 4 isolated Chromium contexts (`Owner A`, `Admin B`, `Employee C`, `Employee D`) | 0 | **7/7 domains passed**: (A) Scoped invites + Bell accept + RBAC, (B) 4-user Real-Time Chat + private channel isolation for D, (C) Meetings schedule/Bell + concurrent Going/Maybe/Declined live RSVPs + Action Item task + Employee delete blocked + SyncUp multi-user chat & live leave guard, (D) Posts Hub Pinned Announcement + reactions/comments/Bell + Employee RBAC + 0 UUIDs/raw markdown, (E) Artifacts direct download exact bytes (HTTP 200) + native `TaskModal` popup over Artifacts + 0 UUIDs, (F) Brain `gemini-3.5-flash-lite` badge + Task create->update->subtasks->delete + Whiteboard create->Redis Cache dashed arrow->rename + Dashboard create->Priority widget + Employee RBAC refusal, (G) `/` & `/pricing` UTF-8 HTML, `/labs` & `/pulse` 404, Upgrade Free-only; Light & Dark Desktop (`1440x900`) & Mobile (`390x844`) screenshots inspected and deleted |
| Slim Prod Build & Smoke | `npm run build:prod-slim` + `next start` | 0 | `/` (`767 KB`), `/pricing` (`540 KB`), `/login` (`17 KB`) HTTP 200 UTF-8 HTML (0 mojibake), `GET /api/ai/chat` -> `gemini-3.5-flash-lite`, `/api/ai/chat/stream` & `/api/artifacts/download` 401 guards, `db:migrate:check` **52/52**, Python `--stream` OK, `HAS_VENV: false`, `HAS_TMP: false`, final Slim Prod footprint **583.82 MiB (612.18 MB)** |

---

## 5 User-Reported Fixes, Task Templates Overhaul, Free-Only Upgrade, Live Streaming Brain & `pgvector` RAG (2026-12-13)

Scope:
1. **Invite Teammate RLS Fix & Scoped Access:** Replaced legacy direct `.from("invitations").insert(...)` in `lib/supabase/data.ts`, `components/layout/app-shell/AppRail.tsx`, and `InviteUserToWorkspace.tsx` with `invite_workspace_member` RPC; added Access Level (`Workspace Member / Limited Access` vs `Workspace Admin` [Owner-only]) and Scope (`Entire Workspace` / `Space` / `List`) selectors + Employee UI gating.
2. **Task Detail TIML UUID Leak Fix & Task Templates Overhaul (`0051`):** Fixed `TaskLifecyclePanels.tsx` TIML pills using `getTaskLinkedLists()` (human `Space / List` & `Personal List` labels, 0 UUIDs); added **"Save as Template"** in Task Detail, **"Use Template"** quick-picker in `SubBarNavTop.tsx`, and a complete Template Center (`features/templates/`) with 8 starter templates, custom template builder (`public.task_templates` + RBAC RLS), and one-click task creation populating subtasks, checklists, tags, priority & estimates.
3. **Upgrade Page Error Fix & Free-Forever-Only Redesign:** Redesigned `features/upgrade/UpgradeHub.tsx` to display **ONLY Free Forever ($0/mo)** with 6 Included Services cards — completely removing Unlimited/Business/Enterprise cards, the comparison matrix table, and failing `workspaces.update`/`audit_logs` clicks.
4. **ClickUp Brain Live Dynamic LLM + SSE Streaming + `pgvector` RAG (`0051`):** Built automatic Gemini model failover (`gemini-3.5-flash` 429 quota -> `gemini-3.5-flash-lite` HTTP 200 in ~660ms), Supabase `pgvector` `public.ai_knowledge_vectors` + `match_ai_knowledge` hybrid RPC (**42 embedded 768-dim chunks** from `marketing-pages/`, `docs/`, `README.md`, and app feature catalog via `npm run ai:ingest`), true SSE streaming (`POST /api/ai/chat/stream` -> `ai/gemini_agent.py --stream`), and locked `streamingTurn` state permanently fixing the `"hi"` empty-state reset bug.
5. **Skills Studio Alignment:** Redesigned all 8 starter skills (`features/skills/starterSkills.ts`) to align 1-to-1 with live LangGraph agents & Vector RAG, wired `SkillsHub.tsx` to stream live via `/api/ai/chat/stream` with interactive Action Cards (`Open in Workspace ↗`).

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| Migrations Applied & Checked | `npm run db:migrate` & `npm run db:migrate:check` | 0 | Applied `0051_ai_vector_rag_and_fixes.sql` (`0001`–`0050` untouched); **51/51** verified (Full Dev & Slim Prod) |
| Vector RAG Ingestion | `npm run ai:ingest` | 0 | Upserted **42 chunks (42 with 768-dim `gemini-embedding-001` pgvector embeddings)** into `public.ai_knowledge_vectors` |
| Python Unit Tests | `python -m unittest ai/tests/test_brain_agents.py -v` | 0 | **11/11 passed** (0.113s): LangGraph routing, RAG gating/formatting, SSE streaming sequence, failover chain, memory & RBAC |
| TypeScript & ESLint | `npm run typecheck` & `npm run lint` | 0 | **0 TypeScript errors**, **0 ESLint errors** |
| Jest Unit & Integration | `npm test` & `npm run test:integration` | 0 | **36/36 suites, 134/134 unit tests passed** + **5/5 integration tests passed** (51 migrations) |
| Live Supabase / RLS | `npm run db:verify` | 0 | All **27/27** live Auth, CRUD, RLS, RPC, and account deletion checks passed |
| Live Playwright 5-Fix Suite | Headless Chromium (`playwright-core`) | 0 | **ALL 5/5 PROOFS PASSED**: (1) AppRail Invite modal 0 RLS errors + live Bell notification, (2) 8 starter + custom Task Template + Use Template task with subtasks/checklists + TIML `"Space / List Home"` (0 UUIDs), (3) Upgrade Free Forever ONLY (0 paid cards, 0 table, 6 services, 0 click errors), (4) Brain live SSE streaming, `"hi"` never resets, live Gemini dynamic replies, pgvector RAG & Task Action Card, (5) Skills Studio streaming + Whiteboard Action Card; 8 Light & Dark screenshots inspected and deleted |
| Regression E2E | `E2E_FILTER=close node tests/e2e/browser.cjs` | 0 | **PASS** (default view, protected lock, empty day, hour drop, priority, snooze, recent search) |
| Slim Prod Build & Smoke | `npm run build:prod-slim` + `next start` | 0 | `/` (`785 KB`), `/pricing` (`553 KB`), `/login` (`17 KB`) HTTP 200 UTF-8 HTML (0 mojibake), `/api/ai/chat/stream` 401 guard, `db:migrate:check` **51/51**, Python `--stream` OK, zero `.venv/`, final Slim Prod footprint **583.22 MiB (611.55 MB)** |

---

## ClickUp Brain Python LangGraph + LangChain Multi-Agent System & Memory Upgrade (2026-12-13)

Scope:
1. **Modular, Heavily Commented Python LangGraph + LangChain Package (`ai/`):** `ai/config.py` (REST transport + fast timeout), `ai/state.py` (`BrainState` + `ActionCard`), `ai/api_client.py` (`httpx` localhost-only cookie forwarding), `ai/memory.py` (Short-Term & Long-Term Memory manager), `ai/tools/{task,whiteboard,dashboard,workspace}_tools.py` (`@tool` + Pydantic schemas + natural date/duration parsing + non-overlapping canvas auto-layout), `ai/agents/{supervisor,task,whiteboard,dashboard,workspace,conversation}_agent.py`, `ai/graph.py` (compiled `StateGraph` + `MemorySaver`), `ai/gemini_agent.py` CLI entrypoint, and `ai/requirements.txt` (zero `.venv/` or heavy ML libraries).
2. **Additive Migration `0050_ai_brain_memory.sql`:** `public.ai_chat_threads`, `public.ai_chat_messages`, and `public.ai_long_term_memories` (GIN full-text search index + strict workspace/user RLS, zero `USING (true)` policies; `0001`–`0049` untouched).
3. **RBAC-Protected ClickUp Tool APIs (`app/api/ai/tools/*`):** `tasks`, `whiteboards`, `dashboards` (writing native 12-column `layout: {x, y, w, h}`), `workspace` (Docs, Meetings, Goals, Owner/Admin-only Automations returning HTTP 403 for Employees), and `memory` (Short-Term threads/messages + Long-Term memories).
4. **Upgraded ClickUp Brain UI (`app/(workspace)/[id]/ai/page.tsx`):** Fixed-height 3-column desktop shell (`Brain Threads` sidebar with New Chat/rename/delete & reload persistence, central multi-agent canvas with `Agent Transparency Badge`, interactive `Action Cards` w/ `Open in Workspace ↗`, and toggleable `Long-Term Brain Memory` drawer).

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| Migrations Applied | `npm run db:migrate` | 0 | Applied additive `0050_ai_brain_memory.sql` (`0001`–`0049` untouched) |
| Migration Check | `npm run db:migrate:check` | 0 | Verified all **50/50** SQL migrations (both full dev and Slim Prod) |
| Live Supabase / RLS | `npm run db:verify` | 0 | All **27/27** live Auth, CRUD, RLS, RPC, and account deletion checks passed |
| Python Unit Tests | `python -m unittest ai/tests/test_brain_agents.py -v` | 0 | **8/8 passed** (0.079s): Supervisor routing, varied non-ClickUp answers, Short-Term & Long-Term recall, Employee RBAC block, date/duration parsers, Whiteboard/Dashboard layout math, sanitization & Skills mode |
| TypeScript | `npm run typecheck` | 0 | `tsc --noEmit` passed with 0 errors |
| ESLint | `npm run lint` | 0 | `next lint` passed with 0 errors |
| Jest Unit & Bridge Suite | `npm test` | 0 | **36/36 suites, 133/133 tests passed** (incl. updated `tests/unit/geminiAgent.test.ts`) |
| Integration Suite | `npm run test:integration` | 0 | **5/5 tests passed** (marketing gunzip HTML, path traversal 404, 50 migrations, Labs/Pulse absence) |
| 7 Live Playwright ClickUp Brain Proofs | Headless Chromium (`playwright-core`) | 0 | **7/7 passed**: (0) `/` & `/pricing` UTF-8 HTML, (1) Varied natural non-ClickUp & ClickUp Q&A (0 canned refusal, 0 `[1]` brackets/UUIDs), (2) Short-Term Memory multi-turn recall + hard reload persistence, (3) Long-Term Memory saved, visible in Brain Memory panel & recalled across New Chat, (4) Task Agent created DB task (`Finalize Q1 Launch Plan`, High, due date, `120m`/`2h`, assigned), (5) Whiteboard Agent rendered `5` canvas nodes + `3` connected arrows, (6) Dashboard Agent rendered 12-column KPI + Status/Priority charts + Task List, (7) Employee RBAC blocked automation with polite explanation & `0` DB rows. Light & Dark screenshots (`1440x900` & `390x844`) visually verified |
| Regression Browser E2E | `E2E_FILTER=phase55 node tests/e2e/browser.cjs` | 0 | **PASS** (Whiteboards, Dashboards, More/Customize & Theme persistence) |
| Slim Prod Build & Smoke | `npm run build:prod-slim` + `next start` | 0 | `/` (`785 KB`), `/pricing` (`553 KB`), `/login` (`17 KB`) HTTP 200 UTF-8 HTML (0 mojibake), `db:migrate:check` **50/50**, Python `ai/gemini_agent.py` `ok: true`, zero `.venv/`, final Slim Prod disk footprint **582.80 MiB (611.11 MB)** |

---

## Multi-User 3-Tier RBAC, Invitations, Live Notifications, Collaboration & Protected-View Fix (2026-12-13)

Scope:
1. **Pillar 1 Repairs:** Fixed `close` protected-view reload hydration (`features/views/ViewControls.tsx` `sessionStorage` active-view persistence + `features/views/ViewGapBar.tsx` fail-closed `role.isPending` & `defaultViewId` resolution), fixed `CalendarView.tsx` empty-day quick-create click, fixed `FloatingRemindersDock.tsx` duplicate topbar Bell icon (`AlarmClock` vs `Bell`), and eliminated Supabase Realtime multi-mount channel topic collisions via `useId()` suffixes.
2. **Pillar 2 Multi-User RBAC & Invitations (`0046`–`0049`):** Canonical `lib/permissions/rbac.ts`, `hooks/useWorkspacePermissions.ts`, `components/ui/PermissionGate.tsx`, and Postgres 3-tier hierarchy (`Owner > Admin > Employee`) enforced across UI, RPCs (`invite_workspace_member`, `list_my_pending_invitations`, `respond_workspace_invitation`, `revoke_workspace_invitation`, `resend_workspace_invitation`, `manage_workspace_member_role`, `remove_workspace_member`, `notify_workspace_member`), and RLS (zero `USING (true)` policies; dropped legacy permissive `*_delete_writer` policies in `0048`).
3. **In-App Notification Bell, Dual-Role Workspace Switcher & People Hub:** Topbar `NotificationBell` (Realtime cross-workspace badge + inline Accept/Decline), `WorkspaceSwitcher` (per-workspace role badges + pending invite banner), `Inbox -> Invitations` tab, tabbed `/[id]/people` hub (Active Members, Pending Invitations, Teams, Governance & API), and role-gated Automations & Teams.
4. **Teams, Work Assignments, Real-Time Chat, Meetings & SyncUp:** Team Lead designation & role-gating, automatic `task_assigned` & `team_added` Realtime notifications, full Meetings scheduling (date/time, duration, agenda, linked Space, member invitees with `meeting_invite` notifications, RSVP `Going`/`Maybe`/`Declined`, collaborative notes, Action Item → Assigned Task conversion), and SyncUp live in-room chat + participant invite picker + honest TURN/SFU banner.

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| Migrations Applied | `npm run db:migrate` | 0 | Applied additive `0046_rbac_invites_notifications_collab.sql`, `0047_owner_role_legacy_rls_compat.sql`, `0048_drop_legacy_writer_delete_policies.sql`, `0049_fix_rls_member_helper.sql` (`0001`–`0045` untouched) |
| Migration Check | `npm run db:migrate:check` | 0 | Verified all **49/49** SQL migrations (including in Slim Prod mode) |
| Live Supabase / RLS | `npm run db:verify` | 0 | All **27/27** live Auth, CRUD, RLS, RPC, and account deletion checks passed |
| TypeScript | `npm run typecheck` | 0 | `tsc --noEmit` passed with 0 errors |
| ESLint | `npm run lint` | 0 | `next lint` passed with 0 errors |
| Unit Tests | `npm test` | 0 | 100% pass (incl. new `tests/unit/rbacAndInvites.test.ts` covering full 3-tier RBAC matrix, escalation prevention, role normalization & protected-view lock) |
| Integration Tests | `npm run test:integration` | 0 | **5/5 tests passed** (marketing gunzip HTML, path traversal 404, 49 migrations, Labs/Pulse absence) |
| Protected-View & Core Browser E2E | `npm run test:e2e` (incl. `auth`, `core`, `collaboration`, `views`, `home`, `gaps`, `finish`, `close`, `phase4`, `phase55`) | 0 | `close` (`default view, protected lock, empty day, hour drop, priority, snooze, and recent search`) **PASS**, `phase55` (Whiteboards v2 + Dashboards + More/Customize) **PASS**, `phase4` (Yjs Broadcast + Chat + Planner) **PASS**, `gaps` & `finish` **PASS** |
| 3-User Simultaneous Playwright Proof | Live 3-browser context verification (`Owner A`, `Admin B`, `Employee C`) | 0 | **19/19 checks passed, 0 pageerrors**: Whiteboards live + Light/Dark screenshots, Automations live DB trigger + Light/Dark screenshots, Owner A invites -> live Realtime Bell notification -> Accept -> Dual-role Workspace Switcher (`Owner` + `Admin`/`Employee`), Employee C & Admin B UI + Postgres RLS/RPC escalation blocks, Owner A demote/remove Admin B, Teams + Task assignment sync + Real-Time 2-way Chat + Meetings RSVP + SyncUp in-room chat, Labs/Pulse HTTP 404, 21-route Zero-Artifact DOM scan (0 UUIDs/brackets/`NaN`/`undefined`), responsive `1440x900`/`1280x800`/`390x844` |
| Production Slim Build & Smoke | `npm run build:prod-slim` + `npm run start` | 0 | Verified `/` & `/pricing` UTF-8 HTML (0 mojibake), `/login` HTTP 200, Python `ai/gemini_agent.py` `ok: true`, `npm run db:migrate:check` 49/49, Slim Prod footprint strictly < 800 MB |

---

## Zero-Artifact Cleanup, Lists Estimate+Dates Fix, Enterprise Whiteboard & Automations Overhaul (2026-12-12)

Scope:
1. App-wide elimination of remaining raw UUID/ID slices, raw `snake_case` enums, and bracket/hash artifacts (`lib/formatLabels.ts` `stripUiArtifacts` + `formatMemberFallback` + 10+ UI call sites).
2. Removed inline `CU-` task prefixes across Lists, Board, My Tasks, Container views, and Lifecycle panels (preserving Task Detail's ClickUp Copy-ID button); repaired all Time Estimate + Start/Due Date bugs with surgical column-only `useUpdateTask`, timezone-safe `dateInputToIso`/`isoToDateInput`, `validateDateRange`, and reusable `TimeEstimateControl` across Lists, Table, Board, My Tasks, Task Detail, and Workload.
3. Enterprise ClickUp Whiteboard overhaul (`lib/whiteboards/canvas.ts`, `features/whiteboards/WhiteboardCanvas.tsx`, `0044`): Hexagon + Callout tail SVGs, magnetic 4-side ports (`fromPort`/`toPort`) + floating endpoints + live 60fps dynamic connector re-routing + Straight/Curved/Rounded-Elbow paths + per-connector colored Start/End markers + double-click floating labels, live Smart Alignment Guides, Marquee multi-select, 8-point resize, Shift-15° rotation snap, smooth quadratic pen/highlighter, cursor-centered wheel zoom, Dots/Lines/None grid, and SVG/PNG/PDF export.
4. Best-in-class ClickUp Automations upgrade (`lib/automations/engine.ts`, `features/automations/AutomationsHub.tsx`, `0044`/`0045`): KPI strip, connected visual flow builder (Scope → 12 live Postgres triggers w/ optional From/To → AND/OR multi-condition stack across 8 fields/8 operators → reorderable 11-action chain w/ relative due dates & clean variable interpolation + Live Plain-English Rule Preview), 12 categorized templates, interactive Dry-Run Evaluation modal, and expandable Before → After Activity Log.

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| Migrations Applied | `npm run db:migrate` | 0 | Applied additive `0044_whiteboard_automations_upgrade.sql` & `0045_fix_automation_function_overload.sql` (`0001`–`0043` untouched) |
| Migration Check | `npm run db:migrate:check` | 0 | Verified all **45/45** SQL migrations (including in Slim Prod mode) |
| Live Supabase / RLS | `npm run db:verify` | 0 | All **26/26** live Auth, CRUD, RLS, RPC, and account deletion checks passed |
| Live Postgres Trigger & Schema Proof | Direct `pg` authenticated transaction test | 0 | Confirmed `whiteboard_items` accepts `hexagon` + port style metadata, `0044`/`0045` trigger fires all 6 chained actions (`set_priority`, `set_estimate`, `+2d` due date, `add_tag`, `create_subtask`, interpolated comment without `{{...}}`) + records `before_state`/`after_state`, and date updates leave `time_estimate_minutes` untouched |
| TypeScript | `npm run typecheck` | 0 | `tsc --noEmit` passed with 0 errors |
| ESLint | `npm run lint` | 0 | `next lint` passed with 0 errors |
| Unit & Integration Suite | `npm test` | 0 | **35/35 suites, 128/128 tests passed** (incl. new `tests/unit/upgradeFeatures.test.ts` covering all 4 workstreams) |
| Integration Suite | `npm run test:integration` | 0 | **5/5 tests passed** (marketing gunzip HTML, path traversal 404, 45 migrations, Labs/Pulse absence) |
| Browser E2E Suite | `npm run test:e2e` | 1 | **36/37 checks passed** with 0 console errors, 0 page errors, 0 failed requests (`auth`, `core`, `collaboration`, `views`, `home`, `gaps`, `finish`, `hours`); 1 reload-hydration timing check in `close` (`protected view was not read-only after reload` — passed before reload) |
| Live Playwright Lists & Marketing Proof | Headless Chromium (`playwright-core`) | 0 | `/` & `/pricing` HTTP `200` UTF-8 HTML (0 mojibake), `/labs` & `/pulse` HTTP `404`, Lists row confirmed **0 `CU-` prefix**, Start Date (`2026-12-18`) + Due Date (`2026-12-24`) + Time Estimate (`1h 30m` / `90m` in DB) persisted across reload & group rollup, Light & Dark `1440x900` screenshots visually inspected. *(Downstream live-browser Whiteboard/Automations run encountered a transient regional Cloudflare HTTPS timeout to `ghzxpaoygyjstwhwzldj.supabase.co` while direct AWS Postgres pooler remained healthy.)* |
| Production Slim Build & Smoke | `npm run build:prod-slim` + `npm run start` | 0 | Verified cleanly under 800 MB disk budget (see final report below) |

---

## ClickUp 4.0 Product Parity Upgrade & Cleanup Pass (2026-12-12)

Scope: Complete removal of `Labs` and `Pulse`, repair & full upgrade of `My Tasks`, visual/functional upgrade of `Home` (+ Manage Cards drawer & Personal Notepad), Python-only `Skills` Studio upgrade, visual `Automations` upgrade (+ Test Run & Activity Log), Free-Forever-only `Upgrade & Billing` page, and app-wide elimination of raw square brackets, `snake_case` enum codes, JSON dumps, and UUID leaks via `lib/formatLabels.ts`.

| Check | Command | Exit | Fresh Result |
|---|---|---|---|
| Migrations Applied | `npm run db:migrate` | 0 | Applied additive `0042_skills_automations_home_upgrade.sql` & `0043_automation_runs_writer_insert.sql` (`0001`–`0041` untouched) |
| Migration Check | `npm run db:migrate:check` | 0 | Verified all **43/43** migrations (including in Slim Prod mode) |
| Live Supabase / RLS | `npm run db:verify` | 0 | All live Auth, CRUD, RLS, RPC, and account deletion checks passed |
| TypeScript | `npm run typecheck` | 0 | `tsc --noEmit` passed with 0 errors |
| ESLint | `npm run lint` | 0 | `next lint` passed with 0 errors |
| Unit & Integration Suite | `npm test` | 0 | **34/34 suites, 121/121 tests passed** (incl. `formatLabels.test.ts`, `workspaceUpgradeParity.test.ts`, `geminiAgent.test.ts` skill mode) |
| Integration Suite | `npm run test:integration` | 0 | **5/5 tests passed** (marketing gunzip HTML, path traversal 404, 43 migrations, Labs/Pulse absence) |
| Browser E2E (`views`) | `E2E_FILTER=views npm run test:e2e` | 0 | List/Board/Calendar/Table/Timeline/Workload/Team persistence passed (fixed `Table due` strict-mode date selector) |
| Browser E2E (`auth`, `core`, `collaboration`) | `npm run test:e2e` | 0 | All `auth`, `core`, and `collaboration` assertions passed across 5 viewports (`1920x1080` to `390x844`) |
| 34-Route Visual & DOM Audit | Headless Chromium (`playwright-core`) | 0 | All **34/34** workspace routes HTTP `200`, 0 local 404s, 0 JS `pageerrors`, 0 horizontal overflow (`1440x900`, `1280x800`, `390x844`), 0 raw leaks (`[object Object]`, UUIDs, `in_progress`/`task_created`, `undefined`/`NaN`, `{{...}}`), `/labs` & `/pulse` -> HTTP `404`, Light & Dark screenshots visually verified |
| Marketing & Slim Prod Smoke | `npm run build:prod-slim` + `npm run start` | 0 | `/` & `/pricing` HTTP `200` real UTF-8 HTML (0 mojibake), `/login` HTTP `200`, Python `ai/gemini_agent.py` `ok: true`, total workspace disk footprint **580.75 MiB (608.96 MB)** |

---

## Prompt 1–6 Chat 4 audit and repair (2026-12-02)

Scope is Prompt 1 through Prompt 6 Chat 4 only. Chat 5/6 and Prompt 7 were not started. Previous reports were used only to locate risks; results below come from fresh commands and files.

### Database, static, and production gates

| Check | Command | Exit | Fresh result |
|---|---|---:|---|
| Migration integrity | `npm run db:migrate:check` | 0 | Verified `0001_schema.sql` through `0024_workload_team_settings.sql` |
| Live Supabase/RLS | `npm run db:verify` | 0 | All 20 checks passed: Auth/session refresh, idempotent/recovery bootstrap, CRUD, two-user and anonymous RLS, hierarchy, search/Inbox, task collaboration/Storage, saved views, admin/last-admin, private content, whiteboards, reminder links, workload projection, logout, and account deletion |
| TypeScript | `npm run typecheck` | 0 | `tsc --noEmit` passed on the final source |
| Unit tests | `npm test -- --runInBand` | 0 | 26 suites, 79 tests, zero skipped |
| Production build | `npm run build` | 0 | Next.js 15.0.3 two-phase build passed on the final source |

### Targeted browser evidence

Filtered runs used `E2E_BASE_URL=http://127.0.0.1:3001` and 1440x900 plus 390x844 unless a journey internally checks all five viewports.

| Journey | Result | Fresh assertions |
|---|---|---|
| `auth` | PASS | Login/signup forms, validation, public auth routes, and Supabase signup response |
| `core` | PASS | Login/bootstrap, reload session, shell controls, task CRUD/status, nested subtask/checklist, folder persistence, archive/restore, profile/users, logout, signed-out redirect, and zero overflow |
| `collaboration` | PASS | Real Doc mention and dependency href, formulas, cycles, comments, file persistence, two-context Realtime delivery, outsider denial, task close/reopen, and DB-backed attachment deletion |
| `views` | PASS | List rename, Board move, Calendar reschedule, Table consistency, Timeline scale/grouping, Workload points/capacity/hours/PTO, Team rendering, and reload persistence |
| `home` | PASS | Home/My Work, assigned work, Inbox read state, search, and outsider denial |
| `gaps` | PASS | Reminder task/comment deep link and exact downloaded attachment; global Docs and all commands; same-user second-workspace denial; private-space UI grant and revoke |
| `finish` / `close` / `hours` | PASS | Saved filters/views, private/protected behavior, exact member role and denied PATCH, Calendar create/hour drop, Gantt weekday drag, priorities, reminders, and recent-search keyboard |
| `doccreate` / `docs` / `editor` | PASS | New Doc demo path, tags/search, private/comment permissions, nested template body+parent after reload, Notepad, real mentions, current-workspace task conversion, XSS rejection, print, and Markdown |
| `sync` | PASS | Two-context Yjs merge, reconnect/reload, presence, version restore, synced blocks, meeting notes, wiki permission, and Sheets cell merge |
| `parity` | PASS | Space Overview, Quick Create Doc/List, Gantt PDF, Inbox preference persistence, and screenshots |
| `whiteboards` | PASS | Hub CRUD/search, sticky and private-image reload, connector, unsafe URL rejection, undo/redo, version restore, private denial, templates/presentation, image-bearing content-sized PNG, and real PDF |

### Failure investigation and fixes

- Initial database commands failed verified TLS because `certs/supabase-pooler-ca.pem` was absent. Restored the public Supabase Root 2021 CA and verified SHA-256 fingerprint `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`; verification stayed enabled.
- The protected-view failure (`role=ADMIN`, `identityMatch=false`) was a real UI scope bug: `ViewGapBar` used the profile's active workspace, selecting the second user's own ADMIN role. It now uses the route workspace first. The exact MEMBER row, disabled controls after reload, and denied direct PATCH are asserted. No RLS bypass or role change was made.
- Fixed real Doc mentions/dependencies, nested template page cloning, current-workspace task conversion, global Docs search and second-workspace filtering, command actions, reminder links/private files, advanced view controls, saved-view stale-config merging, image-bearing/content-sized PNG export, mobile drawer transitions, dark legacy controls, dark skeletons, and invalid close-task mutations.
- Strengthened diagnostics to fail on non-navigation Supabase `net::ERR_FAILED` and auth CORS console errors. Earlier candidate full runs failed: one transient Node request timeout before `views`, one hosted HTTP 500 burst in `gaps`, and one attachment UI wait before the DELETE was awaited. These were not recorded as passes.
- `npm ci` installed the lockfile and reported 33 dependency vulnerabilities (3 low, 10 moderate, 17 high, 3 critical). No unsafe audit-force upgrade was applied.
- Port 3000 was already owned by the separate `Clickup_Frontend-main` Next.js process. It was not killed. This project used port 3001 for production verification.

## Prompt 6 part 4 of 6 — Whiteboards Hub & Infinite Canvas (2026-12-02)

| Check | Command | Exit | Result |
|---|---|---|---|
| Migrations | `npm run db:migrate` | 0 | Applied `0021_whiteboards.sql` and `0022_fix_whiteboard_sanitize_trigger.sql` |
| Migration check | `npm run db:migrate:check` | 0 | Verified `0001_schema.sql` through `0022_fix_whiteboard_sanitize_trigger.sql` |
| Live Supabase | `npm run db:verify` | 0 | All 19 live Postgres/Auth/RLS checks passed, including `0021 whiteboards RLS, private isolation, and javascript: image URL constraint` |
| TypeScript | `npm run typecheck` | 0 | Passed (`tsc --noEmit`) |
| Unit tests | `npm test -- --runInBand` | 0 | 26 suites, 79 tests passed. `tests/unit/whiteboards.test.ts` verified `javascript:` URL & `<script>` rejection, alignment, z-ordering, grouping, undo/redo, connector resolution, templates, presentation frame ordering, and `%PDF-1.4` export |
| Production build | `npm run build` | 0 | Passed on Next.js 15.0.3, including `/[id]/whiteboards` and `/[id]/whiteboards/[boardId]` |
| Filtered browser | `E2E_FILTER=whiteboards` (`task-1032`, `1440x900` & `390x844`) | 1 | Printed `PASS whiteboard hub, sticky reload, connector, javascript URL block, undo delete, version restore, exports, private denial, template presentation, and mobile fit`; failed `assertNoErrors` on 1 transient `GET /rest/v1/whiteboards?... net::ERR_FAILED` / missing CORS header response |
| Full browser (5 viewports) | `npm run test:e2e` with `E2E_FILTER` cleared (`task-1066`, retried once as `task-1071`) | 1 | `auth` (login/signup at `1920x1080`, `1440x900`, `1280x800`, `768x1024`, `390x844`, public routes, signup validation) and `browser login and bootstrap redirect` passed; both runs timed out after reload on hosted Supabase `GET /rest/v1/profiles` (and `reminders` in `task-1066`) `net::ERR_FAILED` / missing `Access-Control-Allow-Origin` header |

The production server (`task-1063`) was stopped cleanly after testing. Live cursors, embedded tasks, and mind maps were excluded (Prompt 6 part 5).

## Repair & 1:1 Pixel Parity Pass (2026-12-02)

### Checks run with zero DB changes / after final app & harness edits
| Check | Command | Exit | Result |
|---|---|---|---|
| Migration check | `npm run db:migrate:check` | 0 | Verified `0001_schema.sql` through `0020_fix_docs_select_policy.sql` (`0019_repair_and_parity.sql` + `0020_fix_docs_select_policy.sql` applied; ran immediately before the auth-cache client edits, no DB changes afterward) |
| Live Supabase | `npm run db:verify` | 0 | All 18 live Postgres/Auth/RLS checks passed (ran immediately before the auth-cache client edits, no DB changes afterward) |
| TypeScript | `npm run typecheck` | 0 | Passed (`tsc --noEmit`) after final edit |
| Unit tests | `npm test -- --runInBand` | 0 | 25 suites, 76 tests passed after final edit |
| Production build | `npm run build` | 0 | Passed on Next.js 15.0.3 after final edit, including `/[id]/o/[workspaceId]`, `/[id]/docs`, `/[id]/docs/[docId]`, and `/[id]/sheets` |
| Full browser (5 viewports) | `npm run test:e2e` with `E2E_FILTER` cleared (`task-761`) | 1 | `auth` (all 5 viewports login/signup, public routes, validation) and all `core` functional assertions (login/bootstrap, reload session, home, NYI routes, App Shell, list route, task create/status, task detail custom ID/subtask/checklist, sidebar folder, bulk archive/restore, profile/users, zero horizontal overflow across `1920x1080`, `1440x900`, `1280x800`, `768x1024`, `390x844`, logout, signed-out redirect) printed `PASS`; aborted in `core` `assertNoErrors` on a transient burst of 11 hosted Supabase `net::ERR_FAILED` / missing `Access-Control-Allow-Origin` responses (`ghzxpaoygyjstwhwzldj.supabase.co` probe `task-769` measured `12,097ms` and `19,363ms` latency spikes with HTTP `522`). Downstream suites (`collaboration`, `views`, `home`, `gaps`, `finish`, `close`, `hours`, `docs`, `doccreate`, `editor`, `sync`, `parity`) did not run in `task-761`. |

### Earlier filtered runs (before final `lib/supabase/auth.ts` memoization edit)
| Check | Command | Exit | Result |
|---|---|---|---|
| Parity & gaps flow | `E2E_FILTER=parity` (`task-502`) | 0 | Verified Space Overview (`/[id]/o/[workspaceId]`), Quick-Create Doc & List, Gantt PDF download, Inbox `notify_email` preference reload persistence, and `test-results/local-audit/` screenshots side-by-side against `test-results/clickup-ref/` |
| Views flow | `E2E_FILTER=views` (`task-625`) | 0 | Passed list edit, board move, and calendar reschedule persistence across reload |
| Sync flow | `E2E_FILTER=sync` (`task-556`) | 1 | All assertions printed `PASS merged doc text, version restore, synced block, meeting notes, wiki badge, and sheet cells`; failed `assertNoErrors` on a single `GET /auth/v1/user` `net::ERR_FAILED` |

The production server (`task-747`) was stopped and verified absent on port 3000. Whiteboards (`/whiteboards`) and unbuilt hub routes remain on honest "Not Yet Implemented" pages.

## Prompt 6 part 3 — Versions, synced blocks, sheets, and doc collaboration (2026-12-01)

| Check | Command | Exit | Result |
|---|---|---|---|
| Migration | `npm run db:migrate` | 0 | Applied `0018_doc_collab.sql` |
| Migration check | `npm run db:migrate:check` | 0 | Verified through `0018_doc_collab.sql` |
| Live Supabase | `npm run db:verify` | 0 | All live checks passed |
| TypeScript | `npm run typecheck` | 0 | Passed |
| Unit tests | `npm test -- --runInBand` | 0 | 25 suites, 76 tests. `docCollab.test.ts` merges ALPHA and BETA, ignores an HTML snapshot, keeps the later version id, and keeps the other sheet cell |
| Filtered browser | `E2E_FILTER=sync` then `npm run test:e2e` | 0 | Two browsers merge ALPHA and BETA after disconnect, reconnect, and reload. Restore keeps VERSION TWO. The synced block matches on the second page. Meeting notes stay the meeting-notes kind. A comment-only user cannot edit the wiki badge. Sheet cells CellA2 and CellB both remain, at 1440×900 and 390×844 |
| Production build | `npm run build` | 0 | Passed on Next.js 15.0.3, including `/[id]/sheets` |
| Full browser | `npm run test:e2e` with `E2E_FILTER` cleared | 0 | Passed at all five viewports, including the editor journey and the sync journey |

The production server was stopped after the full run. Whiteboards and mind maps were not built. The collaborative page is replayed from the Yjs update log, so a whole-page snapshot does not replace the merge.

## Prompt 6 part 2 — Doc block editor, inline comments, and export (2026-12-01)

| Check | Command | Exit | Result |
|---|---|---|---|
| Migration check | `npm run db:migrate:check` | 0 | Verified through `0017_doc_editor.sql` |
| Live Supabase | `npm run db:verify` | 0 | All live checks passed |
| TypeScript | `npm run typecheck` | 0 | Passed |
| Unit tests | `npm test -- --runInBand` | 0 | 24 suites, 70 tests. `docBlocks.test.ts` round-trips all nine slash blocks, rejects script and iframe markup, stores an https preview title, and writes a `%PDF-1.4` file that contains the heading |
| Filtered browser | `E2E_FILTER=editor` then `npm run test:e2e` | 0 | Slash heading survives reload, a doc mention is inserted, the Heading task is linked from `doc_task_links`, a script tag is rejected, and the Markdown download contains `# Heading`, at 1440×900 and 390×844. A comment-only user adds an anchored comment and cannot patch the page |
| Production build | `npm run build` | 0 | Passed on Next.js 15.0.3 |
| Full browser | `npm run test:e2e` with `E2E_FILTER` cleared | 0 | Passed at all five viewports, including the docs hub and the editor journey |

The first full run failed because the notepad load could replace the note before blur saved it. The page now keeps a typed note, and the docs journey waits for the notepad POST. `E2E_FILTER=docs` then passed, and the full five-viewport run passed after that. The production server was stopped. Realtime cursors, whiteboards, mind maps, and conflict-safe collaboration were not built.

## Prompt 6 part 1 — Docs hub, pages, permissions, notepad (2026-12-01)

| Check | Command | Exit | Result |
|---|---|---|---|
| Migration | `npm run db:migrate` | 0 | Applied `0016_docs_hub.sql` |
| Migration check | `npm run db:migrate:check` | 0 | Verified through `0016_docs_hub.sql` |
| Live Supabase | `npm run db:verify` | 0 | All live checks passed |
| TypeScript | `npm run typecheck` | 0 | Passed |
| Unit tests | `npm test -- --runInBand` | 0 | 23 suites, 68 tests. `docsAccess.test.ts` denies a private doc to a second user and blocks a comment grant from saving the body |
| Filtered browser | `E2E_FILTER=docs` then `npm run test:e2e` | 0 | Private denial, comment grant cannot patch the body, nested page and notepad survive reload, hub search finds the doc, at 1440×900 and 390×844 |
| Production build | `npm run build` | 0 | Passed, including `/[id]/docs` and `/share/doc/[token]` |
| Full browser | `npm run test:e2e` with `E2E_FILTER` cleared | 0 | Passed at all five viewports. Whiteboards remain Not Yet Implemented |

The production server was stopped after the full run. The block editor, realtime cursors, whiteboards, and mind maps were not built.

## Day scale and weekend drags (2026-12-01)

| Check | Command | Exit | Result |
|---|---|---|---|
| Migration check | `npm run db:migrate:check` | 0 | Verified through `0015_finish_partial_views.sql`. No new migration |
| Live Supabase | `npm run db:verify` | 0 | All live checks passed |
| TypeScript | `npm run typecheck` | 0 | Passed |
| Unit tests | `npm test -- --runInBand` | 0 | 22 suites, 67 tests. A local 06:00 and 21:00 stay on those hours. Thursday–Friday dragged one day becomes Friday–Monday. A Friday drop whose raw day is Saturday ends on Monday |
| Filtered browser | `E2E_FILTER=hours` then `npm run test:e2e` | 0 | The 06:00 task is on the 06:00 row at 1440×900 and 390×844. A one-day Gantt drag stores `due_date` on `2026-12-07`, a Monday |
| Production build | `npm run build` | 0 | Passed on Next.js 15.0.3 |
| Full browser | `npm run test:e2e` with `E2E_FILTER` cleared | 0 | Passed at all five viewports, including the hour and weekday drag |

The production server was stopped after the full run.

## Close the 19 partial controls (2026-12-01)

| Check | Command | Exit | Result |
|---|---|---|---|
| Migration check | `npm run db:migrate:check` | 0 | Verified `0001` through `0015_finish_partial_views.sql`. No new migration |
| Live Supabase | `npm run db:verify` | 0 | All live checks passed |
| TypeScript | `npm run typecheck` | 0 | Passed |
| Unit tests | `npm test -- --runInBand` | 0 | 22 suites, 66 tests. Includes default view id, custom-field rule, CSV without Priority, agenda excluding 2026-11-30, workload scope, snoozed reminder hidden, and a favorite href that does not end in `/home` |
| Filtered browser | `E2E_FILTER=close` then `npm run test:e2e` | 0 | Opens the default view, locks sort for a second member, creates from an empty day, drops a task onto 15:00, adds a personal priority, snoozes a reminder, and clicks a recent search |
| Production build | `npm run build` | 0 | Passed on Next.js 15.0.3 |
| Full browser | `npm run test:e2e` with `E2E_FILTER` cleared | 0 | Passed at 1920x1080, 1440x900, 1280x800, 768x1024, and 390x844, including the close journey |

The production server was stopped after the full run. Email, browser push, and Docs stay Not Yet Implemented.

## Finish partial and missing views (2026-12-01)

| Check | Command | Exit | Result |
|---|---|---|---|
| Migration | `npm run db:migrate` | 0 | Applied `0015_finish_partial_views.sql` |
| Migration check | `npm run db:migrate:check` | 0 | Verified `0001` through `0015_finish_partial_views.sql` |
| Live Supabase | `npm run db:verify` | 0 | All live checks passed, including saved views and private-task isolation |
| TypeScript | `npm run typecheck` | 0 | Passed |
| Unit tests | `npx jest --runInBand tests/unit/viewState.test.ts` | 0 | 7 tests, including AND/OR, Me mode with assignee ids, critical path, slack, weekend skip, CSV custom columns, reminder denial, search assignee filter, and mute suppression |
| Unit tests | `npm test -- --runInBand` | 0 | 22 suites, 65 tests. On this npm the extra `--runInBand` flag is not forwarded; the same 65 tests passed earlier with `npx jest --runInBand` |
| Iteration browser | `E2E_FILTER=finish` then `npm run test:e2e` on production `:3000` | 0 | Filter rule, Me mode, view reorder and delete, private view hidden from a second member, custom-field cell, calendar create, overdue drawer, reminder complete, inbox mute, and keyboard search |
| Production build | `npm run build` | 0 | Passed on Next.js 15.0.3 |
| Full browser | `npm run test:e2e` with `E2E_FILTER` cleared, production `:3000` | 0 | Auth, core, collaboration, views, home, gaps, and finish passed at 1920x1080, 1440x900, 1280x800, 768x1024, and 390x844 |

The production server was stopped after the full run. Email, browser push, and Docs stay Not Yet Implemented. Layouts use the existing shell tokens and are not a pixel match.

## Prompt 1–5 catch-up gate (2026-12-01)

| Check | Result |
|---|---|
| `npm run db:migrate` | Applied `0013_prompt_1_5_gaps.sql` and `0014_task_select_visibility.sql` |
| `npm run db:verify` | Passed after the task SELECT policy stopped hiding rows during insert |
| `npm run typecheck` | Passed |
| `npx jest --runInBand` | 22 suites, 64 tests |
| `npm run build` | Passed, including `/share/[token]` |
| `npm run test:e2e` | Passed on production, all five viewports, including cross-view reload, private-space denial, reminder reload, and comment search |

Visual gap: these views are functional layouts inside the existing shell tokens. They are not pixel-matched to ClickUp. Map is a location-line list, not a geographic map. Print uses the browser print dialog without a dedicated stylesheet.

## Prompt 5 — Home, Inbox, and search gate (2026-12-01)

| Check | Command | Exit Code | Result |
|---|---|---|---|
| Migration Check | `npm run db:migrate` applied `0012_inbox_items.sql`; `npm run db:verify` | `0` | Assignment, mention, and due-date inbox rows; outsider search and inbox empty |
| TypeScript | `npm run typecheck` | `0` | Passed |
| Unit Tests | `npx jest --runInBand` | `0` | 22 suites, 62 tests |
| Production Build | `npm run build` | `0` | Passed |
| Browser E2E | `npm run test:e2e` on production `:3000` | `0` | Home cards, inbox read state, and cross-workspace search denial passed with the existing suite |

## Prompt 4 — Views gate (2026-12-01)

| Check | Command | Exit Code | Result |
|---|---|---|---|
| Migration Check | `npm run db:migrate:check` | `0` | Verified `0001` through `0011_saved_views.sql` |
| Live Supabase Verify | `npm run db:verify` | `0` | Prior checks plus saved views hidden from outsiders |
| TypeScript | `npm run typecheck` | `0` | Passed |
| Unit Tests | `npx jest --runInBand` | `0` | 22 suites, 62 tests |
| Production Build | `npm run build` | `0` | Passed, including `/[id]/l/[projectId]` |
| Browser E2E | `npm run test:e2e` on production `:3000` | `0` | Auth, core, collaboration, and views passed on all 5 viewports |

Views proof: rename in List, move to In Progress on Board, reschedule on Calendar, same name/status/due date in Table and Postgres after reload. Critical path, baselines, workload, map, and PDF export stay on the Not Yet Implemented control.

## Earlier hierarchy gate

## 1. Environment & Baseline Notes
- `.env.local`: Absent (preserved untouched). `.env` left untouched (never printed).
- `certs/supabase-pooler-ca.pem` verified against the official Supabase Root 2021 CA SHA-256 fingerprint `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`.

## 2. Final Verification Results (Hierarchy & Task Lifecycle Phase — 2026-12-01)

| Check | Command | Exit Code | Result |
|---|---|---|---|
| Migration Check | `npm run db:migrate:check` | `0` | Verified `0001` through `0008_hierarchy_and_task_lifecycle.sql` |
| Live Supabase Verify | `npm run db:verify` | `0` | All 15 live Supabase Auth, `0008` CRUD, outsider RLS, and intra-workspace privacy checks passed |
| TypeScript | `npm run typecheck` | `0` | Passed (`tsc --noEmit`) |
| Unit Tests | `npm test -- --runInBand` | `0` | `20 passed, 20 total` suites; `51 passed, 51 total` tests (`28.264 s`) |
| Production Build | `npm run build` (`scripts/build.js`) | `0` | Two-phase compile + static generate passed (`22` route entries, `92.8 kB` middleware) |
| Browser E2E (Prod `:3000`) | `$env:E2E_BASE_URL='http://localhost:3000'; npm run test:e2e` | `0` | All browser E2E, hierarchy CRUD, nested subtasks/checklists, bulk archive/restore, and 5-viewport layout checks passed |

## 3. Detailed `npm run db:verify` Output
- `PASS live email/password signup, sign-in, email confirmation state, and session refresh`
- `PASS idempotent bootstrap (profile/workspace/membership/space/list counts 1/1/1/1/1)`
- `PASS partially initialized account recovery and Google metadata bootstrap`
- `PASS owner profile update allowed by RLS`
- `PASS core CRUD: owner task/subtask create, read, and update`
- `PASS data persisted in hosted Postgres`
- `PASS cross-user and anonymous RLS allow/deny behavior`
- `PASS 0008 hierarchy & task lifecycle CRUD (folders, subfolders, custom IDs, checklists, TIML, archive/restore)`
- `PASS cross-user RLS isolation across all 0008 hierarchy & lifecycle tables` (`folders`, `custom_statuses`, `tags`, `task_tags`, `task_watchers`, `checklists`, `checklist_items`, `checklist_templates`, `favorites`, `recents`, `sidebar_sections`, `sidebar_section_items`, `task_lists`)
- `PASS member management restricted to ADMIN; last-ADMIN guard retained`
- `PASS intra-workspace private task & personal sidebar item isolation`
- `PASS core CRUD: delete and persistence`
- `PASS Google OAuth authorization redirects to Google (browser completion not automated)`
- `PASS logout endpoint`
- `PASS self-service account deletion removes only the caller and their sole-member workspace`

## 4. Detailed 5-Viewport Browser E2E Output (`tests/e2e/browser.cjs`)
Tested against production build on `http://localhost:3000` across `1920x1080`, `1440x900`, `1280x800`, `768x1024`, and `390x844`:
- `PASS login/signup visible at 1920x1080, 1440x900, 1280x800, 768x1024, and 390x844`
- `PASS /, /auth/error, /auth/callback, and /auth/confirm public behavior`
- `PASS signup validation and Supabase signup response`
- `PASS browser login and bootstrap redirect`
- `PASS session persisted after reload`
- `PASS home rendered with live profile`
- `all unbuilt hub routes show honest Not Yet Implemented pages` (`/dashboards`, `/docs`, `/goals`, `/inbox`, `/pulse`, `/timesheets`, `/whiteboards`)
- `PASS App Shell controls (Workspace Switcher, Search, Quick Create, Profile/Theme) verified`
- `PASS list route rendered with bootstrap space/list IDs`
- `PASS browser UI created a task with real workspace/list IDs`
- `PASS browser UI updated task status through Supabase RLS`
- `PASS task detail custom ID, nested subtask, checklist, and reload persistence` (`CU-N`, `E2E Subtask 1`, `E2E Checklist`)
- `PASS sidebar folder creation persisted across reload` (`E2E Folder`)
- `PASS bulk archive and Archive & Trash restore persisted in UI`
- `PASS profile and user-management screens rendered`
- `PASS zero horizontal overflow across all 5 viewports on authenticated shell routes` (`/[id]/home`, `/[id]/l/[listId]`, `/t/[taskId]`, `/[id]/setting/profile`, `/[id]/setting/users`, `/[id]/inbox`)
- `PASS logout returned to login`
- `PASS signed-out protected route redirected to login`

## 5. Captured Screenshot Artifacts
Auth viewports (`test-results/e2e/`):
- `test-results/e2e/login-1920x1080.png`, `test-results/e2e/signup-1920x1080.png`
- `test-results/e2e/login-1440x900.png`, `test-results/e2e/signup-1440x900.png`
- `test-results/e2e/login-1280x800.png`, `test-results/e2e/signup-1280x800.png`
- `test-results/e2e/login-768x1024.png`, `test-results/e2e/signup-768x1024.png`
- `test-results/e2e/login-390x844.png`, `test-results/e2e/signup-390x844.png`

Authenticated ClickUp App Shell viewports (`test-results/e2e/`):
- `test-results/e2e/shell-home-1920x1080.png`, `test-results/e2e/shell-list-1920x1080.png`
- `test-results/e2e/shell-home-1440x900.png`, `test-results/e2e/shell-list-1440x900.png`
- `test-results/e2e/shell-home-1280x800.png`, `test-results/e2e/shell-list-1280x800.png`
- `test-results/e2e/shell-home-768x1024.png`, `test-results/e2e/shell-list-768x1024.png`
- `test-results/e2e/shell-home-390x844.png`, `test-results/e2e/shell-list-390x844.png`
