# ClickUp Complete v2 — Architecture & Developer Onboarding Guide

## 1. High-Level Architecture

ClickUp Complete v2 runs a unified **Next.js 15 App Router** server (`http://localhost:3000`) serving two tightly integrated surfaces:

1. **Public Marketing Site (1,577 routes):** Handled at the edge in `middleware.ts`, which resolves marketing aliases (`lib/marketing-routes.ts`) and rewrites matching public paths (`/` when signed out or `?marketing=1`, `/pricing`, `/features/*`, `/blog/*`, etc.) to `/api/marketing-render/[[...slug]]`. That route decompresses `marketing-pages/**/*.html.gz` in memory via `zlib.gunzipSync()` and returns clean UTF-8 `text/html` (letting Next.js/CDN handle transport compression without double-gzipping) with strict path-traversal protection and zero collision with authenticated `/[id]/*` routes.
2. **Authenticated ClickUp 4.0 Workspace:** Served under `app/(workspace)/` (`/[id]/*` and `/t/[taskId]`), protected by `middleware.ts` (`@supabase/ssr` `getUser()` cookie refresh), backed by hosted Supabase PostgreSQL (52 SQL migrations with `pgvector` AI Knowledge RAG, strict 3-tier Owner > Admin > Employee Row-Level Security, scoped invitations + live notifications, Task Templates, Short-Term/Long-Term AI Brain Memory, Posts Team Hub reactions/comments, Meetings RBAC, and Realtime collaboration), private signed-URL Storage (plus `/api/artifacts/download`), and the **100% TypeScript `@langchain/langgraph`** ClickUp Brain multi-agent system (`lib/ai/brain/`). Legacy `Labs` and `Pulse` modules have been permanently removed.

---

## 2. Directory Map

| Directory | Responsibility |
|---|---|
| `app/(auth)/` | Public auth entrypoints (`/login`, `/signup`). |
| `app/(workspace)/` | Authenticated route group (zero URL prefix): shell `layout.tsx`, 37 workspace module pages under `[id]/*` (`labs` and `pulse` removed), and `/t/[taskId]`. |
| `app/api/` | Server route handlers: `/api/ai/{chat,chat/stream,summarize}`, `/api/ai/tools/memory` (Thread Sidebar & Brain Memory drawer CRUD), `/api/artifacts/download` (authenticated private Storage direct download/preview), `/api/marketing-render/[[...slug]]`, `/api/send-email`, `/api/v1/tasks`, `/api/webhooks/dispatch`, `/api/cron/dispatch-scheduled`, `/api/import/clickup`, `/api/mcp`. |
| `app/auth/` | Supabase auth callback, email confirmation, error, and session-safe logout (`/auth/logout` -> `/`). |
| `app/emails/` | React Email templates (`InvitationToWorkspace.tsx`) kept here for `npm run email` (`--dir app/emails`). |
| `app/f/[token]/` & `app/share/` | Public token-gated form submission and shared Doc, Dashboard, Whiteboard, and View renderers. |
| `components/ui/` | Reusable design-system primitives (`CuButton`, `CuBadge`, `CuDialog`, `CuPopover`, `Skeleton`, `StatusPill`, `SidebarRow`, `AvatarStack`, `DataRow`, `Button`, `Input`, `Loader`). |
| `components/layout/` | Global 3-region ClickUp 4.0 shell: `app-shell/` (64px `AppRail`, `HomePanel`, `RouteSidebars`, `CustomizeNavModal`), `sidebar/` (Spaces/Folders/Lists tree, privacy & archive modals), `topbar/` (Workspace Switcher with multi-workspace role badges & pending invite banner, live Realtime `NotificationBell` popover with inline Accept/Decline, Search/Command Center `Ctrl+K`, `+ New` modal, User menu), `sub-nav/`, and `shell-states/` (breadcrumbs, skeletons, permission states). |
| `components/providers/` | Root React providers: `Providers.tsx` (QueryClient + Tooltip + Toaster), `ThemeProvider`, `DataProvider`, `UserDataProvider`, and `FormProviders/` (`TaskFormProvider`, `UserProfileFormProvider`, `WorkspaceFormProvider`). |
| `features/` | Cohesive domain modules: `auth`, `home` (bento canvas + Manage Cards drawer), `my-tasks` (6-tab hub + filters/grouping/quick-add/estimates/detail modal), `skills` (Python-powered Brain Skills Studio + custom skill builder), `automations` (connected flow builder + KPI strip + 12 triggers + 11 chained actions + Dry-Run preview + expandable Before/After Activity Log), `upgrade` (ClickUp pricing comparison with Free Forever-only selection), `tasks` (`components/` incl. `TimeEstimateControl`, `modal/`, `hooks/`, `schemas/`), `views`, `docs` (TipTap + Yjs CRDT), `whiteboards` (native SVG/HTML5 infinite canvas w/ magnetic ports, 60fps smart connectors, alignment guides, marquee select, SVG/PNG/PDF export), `dashboards`, `sprints`, `suite`, and `workspace-admin`. |
| `hooks/` | Cross-domain React Query hooks (`useWorkspacePermissions` canonical 3-tier RBAC + Realtime revocation, `useTaskQuery`, `useUpdateTask` surgical column updates, `useWorkspaceHierarchy`, `useWorkspaceRealtime`, `useCurrentAuthUser`, etc.). |
| `lib/` | Pure business logic & data access: `lib/ai/brain/` (100% TypeScript `@langchain/langgraph` multi-agent ClickUp Brain, Zod structured extraction, Smart Scope Guardrail, direct in-process Supabase/RBAC tools, `pgvector` RAG & memory), `lib/ai/cacheInvalidation.ts`, `lib/permissions/rbac.ts` (single canonical Owner > Admin > Employee permission matrix + `isProtectedViewLocked`), `lib/supabase/*`, `lib/actions/*`, `lib/automations/engine.ts`, `lib/formatLabels.ts`, `lib/dateHelpers.ts`, `lib/views/`, `lib/docs/`, `lib/whiteboards/`, `lib/dashboards/`, `lib/collaboration/`, `lib/phase5/`, `lib/shell/`, `lib/pdf/`, `lib/marketing-routes.ts`. |
| `styles/globals.css` | Semantic `--cu-*` CSS custom properties for Light/Dark modes, 10 ClickUp accent palettes, High Contrast mode, dark-mode overrides, and `@media print` view isolation rules. |
| `types/` | Shared domain TypeScript interfaces (`auth.ts`, `domain.ts`, `home.ts`, `navigation.ts`, `index.ts`). |
| `supabase/migrations/` | SQL migrations `0001_schema.sql` through `0051_ai_vector_rag_and_fixes.sql` (immutable) plus additive `0052_posts_meetings_and_brain_upgrades.sql` (Posts Hub metadata, `post_reactions`, `post_comments`, Owner/Admin pin trigger, `post_comment` notification kind, Meetings manage RBAC trigger, Realtime publication — all 52 SHA-256 verified by `scripts/migrate.js --check`). |
| `scripts/` | Build & operations tooling: `build.js`, `prune-prod-nm.js`, `db.js`, `migrate.js`, `seed-multiuser.js`, `verify-supabase.js`. |
| `tests/` | `unit/` (domain + `actions/`), `integration/` (`coreRoutes.integration.test.ts`), `e2e/` (`browser.cjs`, `visual-diff.cjs`), and `visual-baselines/`. |

---

## 3. Core Runtime Flows

### 3.1 Hybrid Marketing & Auth Routing (`middleware.ts`)
1. Static assets (`/assets/*`, `/_next/*`), token-authenticated `/api/v1/*`, `/api/marketing-render/*`, `/auth/logout`, and `/auth/error` bypass cookie refresh.
2. Non-root marketing aliases redirect (`302`) and known marketing slugs (`MARKETING_ROUTES`) rewrite to `/api/marketing-render/<slug>` before App Router `[id]` matching.
3. For `/` and protected workspace routes (`/[id]/*`, `/t/*`), `middleware.ts` refreshes the Supabase session via `@supabase/ssr`:
   - Signed-out `/` (or `/?marketing=1`) rewrites to `/api/marketing-render` (HTTP 200).
   - Signed-in `/` passes to `app/page.tsx` which redirects to `/${activeWorkspaceId}/home`.
   - Unauthenticated protected routes redirect to `/login?next=<safePath>`.

### 3.2 Native TypeScript LangGraph Multi-Agent Flow (`lib/ai/brain/`)
```text
Client (/[id]/ai, /[id]/skills Studio, or SyncUp)
  -> POST /api/ai/chat or /api/ai/chat/stream (verifies Supabase session, builds BrainExecutionContext)
  -> lib/ai/brain/graph.ts (Compiled @langchain/langgraph StateGraph + MemorySaver — runs in-process!):
       1. loadMemory              -> Direct Supabase Short-Term turns + newest-first recentEntities + Long-Term memories + pgvector RAG
       2. supervisor              -> Context-aware multi-turn & correction/retry routing (Task | Whiteboard | Dashboard | Workspace | Conversation)
       3. Specialist Agent        -> Direct in-process Supabase + RBAC tools (`lib/ai/brain/tools/*`);
                                     Task Agent uses Zod primary extraction + canonical dateInputToIso() + DB read-back verification
       4. Conversation Agent      -> Smart Scope Guardrail (`lib/ai/brain/scope.ts`) + live llm.stream() + Anti-Hallucination write guard
       5. finalizeAndSaveMemory   -> Strips any [1] brackets / UUIDs, saves turn + extracts Long-Term facts
  -> Client calls invalidateWorkspaceActionCaches() on onAction & done -> instant SPA updates across Lists, Gantt & Task Modals
```
Zero Python servers, zero subprocess spawning, and zero HTTP loopbacks — deployable in one click on Netlify! See [docs/AI_AGENT_ARCHITECTURE.md](AI_AGENT_ARCHITECTURE.md) and [docs/NETLIFY_DEPLOYMENT.md](NETLIFY_DEPLOYMENT.md).

### 3.3 Supabase, RLS, Realtime & React Query Conventions
- **Client vs. Server Clients:** Browser components use `createClient()` from `@/lib/supabase/client`; Server Components, Route Handlers, and Middleware use `@/lib/supabase/server`.
- **RLS Contract:** Every table in `public` enforces Row-Level Security with zero `USING (true)` policies. Co-member profiles are always fetched via `list_workspace_profiles(p_workspace_id)`. Never edit existing `0001`–`0041` SQL migrations—add a new numbered migration instead and verify with `npm run db:migrate:check`.
- **React Query Keys:** Use domain-scoped keys (`["tasks", workspaceId, listId]`, `["hierarchy", workspaceId]`, `["task", taskId]`, `["savedViews", listId]`) and invalidate related rollup keys (`spaceOverview`, `folderOverview`, `allWorkspaceTasksRollup`) on mutations. Realtime subscriptions (`hooks/useWorkspaceRealtime.ts`, `ListRealtimeSync`, `TaskRealtime`) invalidate queries on `postgres_changes`.

### 3.4 Design Token System (`styles/globals.css` + `tailwind.config.ts`)
- Pre-hydration script in `app/layout.tsx` reads `cu_theme_mode`, `cu_theme_accent`, and `cu_theme_contrast` from `localStorage` before first paint to prevent dark-mode flash.
- Always use semantic `cu-*` Tailwind tokens (`bg-cu-page`, `bg-cu-surface`, `bg-cu-hover`, `border-cu-border`, `text-cu-text`, `text-cu-text-secondary`, `text-cu-text-muted`, `bg-cu-accent`) so components automatically support Light, Dark, all 10 accents, and High Contrast modes.
- Keep `tailwind.config.ts` `content` paths aligned whenever adding new top-level UI directories.

---

## 4. How to Add a New Workspace Module or Task View

### Adding a New Workspace Module (`/[id]/<module>`)
1. **Route Entrypoint:** Create `app/(workspace)/[id]/<module>/page.tsx` as a thin client/server page shell.
2. **Feature Module:** Place domain UI, subcomponents, and hooks under `features/<module>/` (automatically scanned by Tailwind CSS).
3. **Data Layer:** Add typed Supabase queries in `lib/supabase/<module>.ts` (respecting workspace RLS) and shared types in `types/`.
4. **Navigation & Middleware:** Register the module in `lib/shell/nav.ts` (for `AppRail` / `HomePanel` / `More`) and add the route segment to `WORKSPACE_ROUTE` in `middleware.ts` so unauthenticated access redirects to `/login`.
5. **Verification:** Add unit tests in `tests/unit/`, run `npm run typecheck && npm run lint && npm test && npm run build:slim`.

### Adding a New Task View
1. Implement the view component under `features/views/` (use `next/dynamic(..., { ssr: false })` in `app/(workspace)/[id]/l/[projectId]/page.tsx` if it pulls heavy visualization libraries).
2. Add the view tab button with a deterministic `data-testid="view-tab-<name>"` in `components/layout/sub-nav/SubBarNavTop.tsx` (primary bar) or `features/views/ViewGapBar.tsx` (extra views).
3. Wire `applyViewQuery` from `lib/views/viewState.ts` so filters, sorting, Me Mode, and custom fields work consistently across views, and add its `[data-testid="<name>-view"]` selector to the `@media print` block in `styles/globals.css`.
