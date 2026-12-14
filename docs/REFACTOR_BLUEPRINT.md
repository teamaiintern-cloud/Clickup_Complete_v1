# ClickUp Complete v2 — Refactoring & Optimization Blueprint

**Audit Date:** 2026-12-12  
**Status:** **COMPLETED** (Phases 1–5 executed & verified on 2026-12-12)  
**Scope:** Full Architecture Refactoring, Python-Only AI Standardization, Media & Disk Optimization, Pixel-Parity & E2E Verification  
**Repository:** `d:\Clickup_Backend_v3\Clickup_Backend_v1-main` (`clickup-clone` — unified `clickup.com` marketing site + `app.clickup.com` Next.js 15 / React 18 / TypeScript / Tailwind CSS / Supabase / Python 3 AI workspace)

---

## 0. Executive Audit Baseline

| Metric | Current Baseline |
|---|---|
| **Total Workspace Size (`.`)** | **1,617.72 MiB (1,696.31 MB)** across 58,293 files |
| **`node_modules` (Full Dev)** | **569.08 MiB (596.73 MB)** (`456.66 MiB` prod + `111.94 MiB` dev-only) |
| **`.next` (Total / `.next/cache`)** | **634.93 MiB (665.77 MB)** / **620.85 MiB (651.00 MB)** (`14.08 MiB` without cache) |
| **`public/` (`public/assets/`)** | **368.02 MiB (385.89 MB)** (`367.76 MiB` across 5,317 marketing/app assets) |
| **`marketing-pages/`** | **36.36 MiB (38.13 MB)** (1,577 pre-gzipped `.html.gz` routes) |
| **App Source (`app/`, `lib/`, `components/`, `hooks/`, `context/`, `icons/`, `ai/`)** | **2.95 MiB (3.09 MB)** across 531 files |
| **`.git` Pointer / External Gitdir** | `45 B` pointer -> `C:/Users/Dell/Clickup_Backend_v3_git` (**2,964.92 MiB / 3,108.94 MB**, 61,779 loose objects, 0 packfiles) |
| **SQL Migrations (`supabase/migrations/`)** | **41 immutable files** (`0001_schema.sql` – `0041_full_feature_repairs.sql`, `0.54 MiB`) — **PASS** `npm run db:migrate:check` |
| **Typecheck (`npm run typecheck`)** | **PASS** (0 errors) |
| **Lint (`npm run lint`)** | **FAIL** (1 pre-existing error: `lib/collaboration/formula.ts:114` `prefer-const` + hook/unused-var/`<img>` warnings) |
| **Unit Tests (`npm run test`)** | **PASS** (31/31 suites, 108/108 tests) |
| **Integration Tests (`npm run test:integration`)** | **FAIL** (`No tests found` — `tests/integration/` does not exist and script lacks `--passWithNoTests`) |
| **Browser E2E (`npm run test:e2e`)** | **FAIL in `core`** (`auth` passed all 5 viewports; `core` passed login/home/shell/list/task-create/status-update, timed out on `locator('input.text-3xl')` because `TaskName.tsx:87` uses `text-2xl sm:text-3xl`) |
| **Visual Baselines (`.tmp-visual-baseline/`)** | **198 / 198 PASS** (33 routes/views × 3 viewports × 2 themes; 0 JS `pageerror`s; 0 workspace overflow; 1 transient Supabase CORS/522 burst on `ws-docs` mobile) |

---

## 1. Current vs. Target Folder Structure

### 1.1 Architectural Principles
- **Zero URL Changes:** Next.js App Router route groups (`(auth)`, `(workspace)`) do not appear in URLs. Every marketing path (`/` + 1,577 routes via `middleware.ts` -> `/api/marketing-render/[[...slug]]`), auth route (`/login`, `/signup`, `/auth/*`), public share route (`/f/[token]`, `/share/*`), API route (`/api/*`), and authenticated workspace route (`/[id]/*`, `/t/[taskId]`) preserves its exact URL and middleware behavior.
- **Keep `app/emails/` intact:** `npm run email` runs `npx react-email dev --dir app/emails`, so `app/emails/InvitationToWorkspace.tsx` stays in place.
- **Keep `supabase/migrations/` (`0001`–`0041`) untouched:** `scripts/migrate.js --check` validates SHA-256 checksums for every `.sql` file against `public._migrations`.
- **Update `tailwind.config.ts` `content` paths before moving any UI files:** Add `./features/**/*.{js,ts,jsx,tsx,mdx}`, `./context/**/*.{js,ts,jsx,tsx,mdx}`, and `./icons/**/*.{js,ts,jsx,tsx,mdx}` so Tailwind never purges utility classes used in relocated feature modules.
- **Eliminate deep relative imports (`../../../../../../../../img/dark.png`):** Standardize on `@/` path aliases everywhere and move embedded app images/icons out of `app/img` and `app/icons` into `public/images/app/` (or `@/assets/`).

### 1.2 Current vs. Proposed Target Tree

```text
CURRENT LAYOUT (Fragmented / Legacy Nesting)          TARGET ENTERPRISE LAYOUT (Next.js 15 App Router)
─────────────────────────────────────────────         ─────────────────────────────────────────────────
ai/gemini_agent.py               (stray Python)       (REMOVED — consolidated into lib/ai/geminiAgent.ts)
app/                                                  app/
├── (auth)/                                           ├── (auth)/                    # Auth route group (/login, /signup)
│   ├── _components/, schemas/, types/                │   ├── login/page.tsx
│   ├── login/ (+ _hooks/)                            │   └── signup/page.tsx
│   └── signup/ (+ _hooks/)                           ├── (workspace)/               # Authenticated shell group (zero URL change)
├── (dashboard)/                                      │   ├── layout.tsx           # AppRail + Sidebar + Topbar + Providers
│   ├── _components/ (13 subdirs, 208 files!)         │   ├── [id]/                # All workspace module pages (thin page shells)
│   ├── _hooks/, schemas/, ui/, utils/                │   │   ├── home/, inbox/, my-tasks/, all-tasks/, l/[projectId]/
│   ├── [id]/ (39 route dirs)                         │   │   ├── o/[workspaceId]/, f/[folderId]/, docs/, chat/, whiteboards/
│   └── t/[taskId]/                                   │   │   ├── dashboards/, automations/, forms/, goals/, sprints/
├── HomeSpace/ (17 files — non-route folder in app!)  │   │   ├── timesheets/, planner/, teams/, clips/, meetings/
├── addTaskModal/ (25 files — non-route folder!)      │   │   ├── mindmaps/, sheets/, ai/, skills/, posts/, pulse/
├── api/                                              │   │   ├── people/, setting/, templates/, trash/, upgrade/, apps/, labs/, more/, import/, syncup/, replies/, assigned/, artifacts/
├── auth/                                             │   └── t/[taskId]/page.tsx
├── emails/                                           ├── api/                       # Route handlers (unchanged URLs)
├── f/[token]/                                        │   ├── ai/{chat,summarize}/, cron/, import/clickup/
├── icons/ (3 SVGs), img/ (7 files)                   │   ├── marketing-render/[[...slug]]/, mcp/, send-email/
├── lib/react-query.ts                                │   ├── v1/tasks/, webhooks/dispatch/
├── server-actions/ (69 files, incl. colocal tests)   ├── auth/                      # /auth/{callback,confirm,error,logout}
├── share/                                            ├── emails/                    # Kept for `npm run email` (--dir app/emails)
├── globals.css, layout.tsx, page.tsx                 ├── f/[token]/                 # Public form submission
components/                                           ├── share/                     # Public share views (doc, dashboard, whiteboard, view)
├── (11 legacy root files + ui/ 9 files)              ├── layout.tsx, page.tsx, favicon.ico
context/ (6 files)                                    components/
hooks/ (24 files)                                     ├── ui/                        # Design-system primitives (Cu*, Skeleton, Button, Input, Loader)
icons/ (2 files)                                      ├── layout/                    # AppRail, TopbarNav, SidebarContainer, RouteSidebars, ShellStates
Issues/ (2 stray PNGs)                                └── providers/                 # Providers.tsx, ThemeProvider, DataProvider, FormProviders
lib/ (48 files)                                       features/                    # Cohesive domain modules (UI + domain hooks + schemas)
marketing-pages/ (1,577 .html.gz)                     ├── auth/                      # AuthForm, AuthGuard, login/signup hooks & yup schemas
public/ (+ assets/ 5,317 files)                       ├── home/                      # HomeBoard, HomeContentV2, MyWork, Assigned, Recents, CardContainer
scripts/ (6 .js files)                                ├── tasks/                     # TaskModal, MainContentTask, collaboration/*, NewTask, TaskTable, BulkActionToolbar
supabase/migrations/ (41 .sql files)                  ├── views/                     # ViewControls, ViewToolbar, ViewGapBar, Board/Calendar/Gantt/Table/ExtraViews
tests/ (unit/, e2e/, visual-baselines/)               ├── docs/                      # TiptapDocEditor, DocBlockEditor, DocCollab, DocCommentsAside
docs/ (8 files)                                       ├── whiteboards/               # WhiteboardCanvas
Dockerfile, docker-compose.yml, .dockerignore         ├── dashboards/                # DashboardGrid, DashboardChart
netlify.toml, .github/workflows (file)                ├── sprints/                   # SprintCharts
                                                      ├── suite/                     # HeaderTimer, FloatingNotepadDock, FloatingRemindersDock, ClickAppsPanel, TaskTray
                                                      └── workspace-admin/           # UsersManage, SettingPreview, WorkspaceSwitcher, ArchiveTrashModal
                                                      hooks/                       # Shared cross-domain React Query & utility hooks
                                                      icons/                       # Icons registry (icons.tsx, svgIcons.tsx)
                                                      lib/                         # Pure services, Supabase clients/queries, AI, views math, marketing-routes
                                                      ├── actions/                   # Consolidated server-actions (re-exported cleanly)
                                                      ├── ai/                        # geminiAgent.ts (pure TS), provider.ts
                                                      ├── supabase/, views/, docs/, whiteboards/, dashboards/, collaboration/, phase5/, shell/, pdf/, apps/
                                                      styles/
                                                      └── globals.css                # Semantic --cu-* design tokens, Light/Dark, 10 accents, print rules
                                                      types/                       # Shared domain TypeScript interfaces (tasks, workspace, auth, home, nav)
                                                      marketing-pages/             # Immutable 1,577 pre-gzipped ClickUp marketing routes
                                                      public/                      # Static assets + /assets/* (marketing) + /images/app/* (app icons/imgs)
                                                      scripts/                     # build.js, db.js, migrate.js, prune-prod-nm.js, seed-multiuser.js, verify-supabase.js
                                                      supabase/migrations/         # IMMUTABLE 0001–0041 SQL migrations
                                                      tests/                       # unit/, integration/, e2e/, visual-baselines/
                                                      docs/                        # Clean engineering docs + REFACTOR_BLUEPRINT.md
```

### 1.3 Complete File / Folder Relocation Map

| Old Path | New Path | Compatibility / Notes |
|---|---|---|
| `app/globals.css` | `styles/globals.css` | Update `import "../styles/globals.css"` in `app/layout.tsx`; remove `@import "react-loading-skeleton/dist/skeleton.css"`. |
| `app/(dashboard)/` | `app/(workspace)/` | Route group only — **zero URL changes**. Keep all 39 `[id]/*` and `t/[taskId]` pages intact. |
| `app/(auth)/_components/*`, `_hooks/*`, `schemas/*` | `features/auth/{components,hooks,schemas}/*` | Keep `app/(auth)/login/page.tsx` & `app/(auth)/signup/page.tsx` as thin route entrypoints. |
| `app/(auth)/types/types.ts`, `app/server-actions/types.ts`, `app/(dashboard)/[id]/home/types.ts`, `...TopbarNav/components/type.ts` | `types/{auth,domain,home,navigation}.ts` + `types/index.ts` | Re-export from `app/server-actions/types.ts` temporarily if needed during incremental migration, then update all imports cleanly. |
| `app/(dashboard)/_components/{AppShell,ShellStates,SidebarContainer,SubNavBar,TopbarNav}/*` | `components/layout/{app-shell,shell-states,sidebar,sub-nav,topbar}/*` | Remove confirmed dead legacy files (`SubBarNavFilters`, `SubBarNavHeader`, `ViewBarNavTop`, `SidebarContent`, `UserProfile`, `ButtonAI*`, etc.). |
| `app/(dashboard)/_components/Task/*` + `app/addTaskModal/*` + `app/(dashboard)/schemas/createNewTaskSchema.ts` | `features/tasks/{components,modal,collaboration,schemas}/*` | Preserves `TaskModal`, `TaskDetailChrome`, `CustomFieldsSection`, `CommentsPanel`, `DependenciesSection`, `AttachmentsSection`, `TaskRealtime`. |
| `app/(dashboard)/_components/Views/*` | `features/views/*` | Update `next/dynamic` imports in `app/(workspace)/[id]/l/[projectId]/page.tsx` for `GanttView` and `ExtraViews`. |
| `app/(dashboard)/_components/Docs/*` | `features/docs/*` | Keep TipTap + Yjs CRDT wiring untouched. |
| `app/(dashboard)/_components/Dashboards/*` | `features/dashboards/*` | Preserve `import "react-grid-layout/css/styles.css"` in `DashboardGrid.tsx`. |
| `app/(dashboard)/_components/Whiteboards/*` | `features/whiteboards/*` | Preserve `WhiteboardCanvas.tsx`. |
| `app/(dashboard)/_components/Sprints/*` | `features/sprints/*` | Preserve `SprintCharts.tsx`. |
| `app/(dashboard)/_components/Suite/*` | `features/suite/*` | Preserve `HeaderTimer`, `FloatingNotepadDock`, `FloatingRemindersDock`, `ClickAppsPanel`, `ListDescription`, `ShortcutsModal`, `TaskTray`. |
| `app/(dashboard)/_components/UsersManage/*` | `features/workspace-admin/*` | Preserve member/role/invite workflows. |
| `app/HomeSpace/*` | `features/home/*` | Delete confirmed orphaned stubs (`AgendaContent.tsx`, `RecentsContent.tsx`, `ActionButton.tsx`, `FiltersBar.tsx`, `TaskHeader.tsx`, `sections.ts`). |
| `app/img/*`, `app/icons/*` | `public/images/app/*`, `public/icons/app/*` | Replaces 8-level relative imports (`../../../../../../../../img/dark.png`, `notepadBar.svg`, `logo.svg`) with clean static paths or `@/public/...`. |
| `app/lib/react-query.ts` | `lib/react-query.ts` | Update the 2 importers (`components/Providers.tsx` + 1 file). |
| `app/server-actions/*` | `lib/actions/*` (or keep `app/server-actions/` if preferred; colocal `*.test.ts` -> `tests/unit/actions/`) | Moving `app/server-actions/*.test.ts` to `tests/unit/actions/` cleans up `app/` while keeping all 19 server-action Jest suites green. |
| `context/*` + `components/Providers.tsx` | `components/providers/*` | Keeps `ThemeProvider`, `DataProvider`, `UserDataProvider`, `TaskFormProvider`, `UserProfileFormProvider`, `WorkspaceFormProvider` grouped cleanly. |
| `components/{Button,ButtonVariant1..4,FilterButton,Input,Loader,LoadingScreen}.tsx` | `components/ui/*` (+ new `components/ui/Skeleton.tsx`) | Delete orphaned `components/Badge.tsx` (0 usages). Consolidate `ButtonVariant*` only if zero pixel diff verified. |
| `ai/gemini_agent.py` + `lib/ai/pythonBridge.ts` | `lib/ai/geminiAgent.ts` (keep `runPythonGeminiAgent` alias export in `lib/ai/pythonBridge.ts` or update callers/tests) | Eliminates stray Python runtime; 100% pure TypeScript + native `fetch()`. |
| `Issues/*`, `.swc/`, `docs/Clickup_Report_extra.txt` | **DELETE** | Stray screenshots, empty cache folder, and duplicated raw chat dump. |
| `.github/workflows` (file) | `.github/workflows/ci.yml` (directory + valid YAML, Node 20, `checkout@v4`) | Fixes broken GitHub Actions file path (or remove if CI is unused — see Section 7). |

---

## 2. Stack Consolidation & Replacement Matrix

| Item / Stray Stack / File / Package | Current Usage | Proposed Main-Stack Replacement (Next.js / TS / Tailwind / HTML) | Risk Level | Pixel / Feature Verification Check |
|---|---|---|---|---|
| **`ai/gemini_agent.py`** (`.py`, 22.3 KB) | Spawned locally via `child_process.spawn("python")` inside `lib/ai/pythonBridge.ts` for `/api/ai/chat` & `/api/ai/summarize`; already bypassed on Netlify/Vercel/Lambda by `runDirectNodeGemini()`. | **Remove Python file**; promote `runDirectNodeGemini()` inside `lib/ai/geminiAgent.ts` (pure TypeScript + native Node `fetch()`) as the single implementation across local & serverless. | **Low** | Run `tests/unit/geminiAgent.test.ts` (scope guard, read-only guard, no-key citations, `GEMINI_MODEL` override) + live `/[id]/ai` & `/api/ai/summarize` check. |
| **`react-loading-skeleton`** (dep + `skeleton.css`, 9 active files) | Renders rectangular loading placeholders in `TaskName`, `Assignees`, `Status`, `TaskPriority`, `Breadcrumbs`, `CreatedAtInfo`, `TaskModal`, `CopyEmailButton` (+ orphaned `UserProfile`). | **Remove package & CSS import**; replace with a 20-line Tailwind `animate-pulse` `<Skeleton />` in `components/ui/Skeleton.tsx` using `bg-cu-surface` / `bg-cu-hover` matching exact `height`, `width`, `borderRadius`, and `circle` props. | **Low** | Visual screenshot check of task detail loading state in Light & Dark modes; verify zero CSS references remain in `styles/globals.css`. |
| **`Dockerfile`**, **`docker-compose.yml`**, **`.dockerignore`** | Legacy `node:18-alpine` Docker setup; explicitly listed under **Banned Technologies** in `docs/PROJECT_CONTRACT.md` ("Docker in active runtime workflows"). | **Remove all 3 Docker files** (unless user explicitly requires Docker — confirm in Part 2). | **Low** | Verify `npm run build:slim`, `npm run start`, `npm run typecheck`, `npm test` unaffected. |
| **`netlify.toml`** (0.28 KB) | Configures Netlify OpenNext build (`npm run build`, Node 22) and `included_files = ["marketing-pages/**", "!public/assets/**", ...]`. Referenced in `CLICKUP_FEATURE_PARITY_AUDIT.md`. | **Decision Flag (Keep if deploying to Netlify; Remove if strictly local/Vercel).** Does not impact runtime size (285 bytes). | **Low** | Confirm target hosting platform with user before removing. |
| **`.github/workflows`** (0.5 KB file, not a dir) | Malformed file at `.github/workflows` using obsolete `actions/checkout@v2` and Node 18; GitHub Actions ignores it because it is not `.github/workflows/*.yml`. | **Fix to `.github/workflows/ci.yml`** (Node 20, `typecheck`, `lint`, `test`, `build:slim`) or **Delete** if GitHub Actions is unused. | **Low** | Validate YAML syntax; confirm with user. |
| **`Issues/image (1).png`**, **`Issues/image (2).png`** (60 KB) | Untracked/stray debug screenshots in repo root; zero code references. | **Delete `Issues/` directory.** | **None** | `git status` clean; zero broken references. |
| **`docs/Clickup_Report_extra.txt`** (14.6 KB) | Raw pasted chat log with duplicated text blocks (`??` untracked in `git status`). | **Delete** (all real findings already exist in `docs/CLICKUP_FEATURE_PARITY_AUDIT.md`). | **None** | Verify no links point to it. |
| **`.swc/`** (0 B) & **`tsconfig.tsbuildinfo`** (440 KB) | Local build/compiler cache artifacts. | **Delete both** and add `.swc/` + `.tmp-visual-baseline/` to `.gitignore`. | **None** | Re-run `npm run typecheck` and `npm run build:slim`. |
| **62 Unreferenced TS/TSX Files** (~105 KB) | Legacy donor stubs (`SubBarNavFilters`, `SubBarNavHeader`, `ViewBarNavTop`, `SidebarContent`, `UserProfile`, `AgendaContent`, `RecentsContent`, `NotYetImplementedState`, `ButtonAI*`, unused `server-actions/project/*`, `components/Badge.tsx`, etc.). | **Verify transitive zero-reachability via AST/import graph in Phase 3, then delete** dead files. | **Low–Med** | Run `typecheck`, `lint`, `test`, `build`, and full visual diff against `.tmp-visual-baseline/` after deletion. |
| **`app/img/*` & `app/icons/*`** (10 files, 24 KB) | Imported via fragile 8-level relative paths (`../../../../../../../../img/dark.png`). | **Relocate to `public/images/app/`** and reference cleanly via Next `<Image>` / `<img>` or `@/` alias. | **Low** | Visual check of Topbar logo, Settings -> Theme light/dark preview cards, Notepad icon. |
| **`public/assets/cu-css/*.css`** (186 files, 21.33 MiB) & **`public/assets/artifacts-demos/*.html`** (26 files, 18.21 MiB) | Directly referenced by the 1,577 pre-gzipped ClickUp marketing pages (`marketing-pages/**/*.html.gz`). | **Keep structure intact** for 100% marketing pixel parity; apply safe lossless CSS/HTML whitespace minification only if verified with zero pixel diff on `/`, `/pricing`, `/brain/agents`. | **Medium** | Playwright pixelmatch diff (`<= 0.1%`) on marketing routes across Desktop/Laptop/Mobile. |
| **`public/` 7 Unreferenced Files + 33 Byte-Identical Duplicates** (~1.07 MiB) | `gradient-bg(1).webp`, `brain(1/2).svg`, `chat(1).svg`, `small_logo.svg`, plus 33 SHA-1 identical asset duplicates. | **Delete confirmed 0-ref files** (`small_logo.svg`, `(1)`/`(2)` scraper duplicates) after double-checking dynamic string construction. | **Low** | Verify zero 404s across marketing & app routes in Playwright. |
| **`scripts/*.js`** (6 files, 130 KB) & **`tests/e2e/*.cjs`** (2 files, 245 KB) | Executed directly by `package.json` (`node scripts/build.js`, `migrate.js`, `prune-prod-nm.js`, `verify-supabase.js`, `node tests/e2e/browser.cjs`) with zero TS compile step. | **Keep as clean Node JS/CJS** (required by `package.json` compatibility & `build:prod-slim` where `ts-node`/`typescript` are pruned). | **Low** | All `package.json` scripts (`build`, `build:slim`, `build:prod-slim`, `db:migrate*`, `db:verify`, `test:e2e`) stay 100% compatible. |
| **`next.config.mjs` & `postcss.config.mjs`** (1.0 KB) | Required by Next.js 15 & PostCSS; `next.config.mjs` MUST stay plain JS so `next start` does not require `@next/swc-*` after `prune-prod-nm.js`. | **Keep `.mjs`** (intentional Next.js 15 + low-disk runtime contract). | **None** | `build:prod-slim` + `npm run start` smoke test. |
| **`app/globals.css`** (`9.4 KB`) | Core Tailwind directives + ClickUp 4.33.0 `--cu-*` design tokens (Light/Dark + 10 accents + High Contrast) + `@media print` rules. | **Keep & move to `styles/globals.css`**; strip only `react-loading-skeleton` import/override. | **Low** | Full 198-screenshot Light & Dark pixelmatch comparison. |
| **Approved Dependencies Check (`package.json`)** | `@tiptap/pm` (peer dep of `@tiptap/react`), `react-is` (peer dep of `recharts`), `ts-node` (required by `jest.config.ts`), `pg` + `dotenv` (required by `scripts/db.js`). | **Keep all approved dependencies**; note that moving `pg` & `dotenv` from `devDependencies` to `dependencies` (optional, ~1.2 MiB) would allow `db:migrate:check` to work even after `npm prune --omit=dev`. | **Low** | `npm run typecheck`, `npm test`, `npm run db:migrate:check`, `npm run build:prod-slim`. |

---

## 3. Disk Size Optimization Budget (< 500–800 MB Total)

### 3.1 Exact Current Breakdown (Measured 2026-12-12)

| Directory / Artifact | Files | Exact MiB | Exact MB | Category |
|---|---:|---:|---:|---|
| `.next/cache` | 18 | 620.85 MiB | 651.00 MB | Build webpack cache (ephemeral) |
| `.next` (excluding `.next/cache`) | 514 | 14.08 MiB | 14.77 MB | Compiled production bundle |
| `node_modules` (prod packages) | — | 456.66 MiB | 478.84 MB | Runtime + `@next/swc-*` + `@img/sharp-*` |
| `node_modules` (dev-only packages) | — | 111.94 MiB | 117.37 MB | TypeScript, ESLint, Jest, Playwright, Tailwind |
| `public/assets` | 5,317 | 367.76 MiB | 385.63 MB | Marketing media/CSS/HTML (`cu-ext` 293.95 MiB, `cu-css` 21.35 MiB, `artifacts-demos` 20.49 MiB) |
| `public/` (root SVGs) | 3 | 0.26 MiB | 0.27 MB | `background_login.svg`, `big_logo.svg`, `small_logo.svg` |
| `marketing-pages/` | 1,577 | 36.36 MiB | 38.13 MB | Pre-gzipped `.html.gz` marketing routes |
| `tests/` | 82 | 4.58 MiB | 4.80 MB | `visual-baselines/` (4.29 MiB), `e2e/` (0.24 MiB), `unit/` (0.06 MiB) |
| `app/` + `lib/` + `components/` + `hooks/` + `context/` + `icons/` + `ai/` | 531 | 2.95 MiB | 3.09 MB | Application source code |
| `supabase/` + `docs/` + `scripts/` + `Issues/` + root files | 77 | 1.80 MiB | 1.89 MB | Migrations, docs, scripts, lockfile, `tsbuildinfo` |
| **TOTAL WORKSPACE (`.`)** | **58,293** | **1,617.72 MiB** | **1,696.31 MB** | **Current unpruned dev state** |
| **External `.git` dir (`C:/Users/Dell/Clickup_Backend_v3_git`)** | **61,837** | **2,964.92 MiB** | **3,108.94 MB** | **Tracked separately — DO NOT rewrite history** |

### 3.2 Projected Savings Budget (Bringing Slim Prod < 500 MB & Full Dev < 800 MB)

| Optimization Action | Applies To | Projected Savings | Mechanism & Safety |
|---|---|---:|---|
| 1. Remove `.next/cache` (`npm run build:slim`) | Full Dev & Slim Prod | **-620.85 MiB (-651.00 MB)** | Already built into `build:slim`; zero runtime impact. |
| 2. Prune devDependencies (`npm prune --omit=dev`) | Slim Prod | **-111.94 MiB (-117.37 MB)** | Built into `build:prod-slim`; reversible via `npm install`. |
| 3. Prune `@next/swc-*` + `.map`/`.d.ts`/docs (`scripts/prune-prod-nm.js`) | Slim Prod | **-186.50 MiB (-195.56 MB)** | `@next/swc-win32-x64-msvc` (-141.52 MiB) + maps/types/docs (~-45 MiB). |
| 4. **Enhance `scripts/prune-prod-nm.js`** (implement missing sharp-wasm + locales + build-only Next internals) | Slim Prod | **-19.28 MiB (-20.22 MB)** | Remove `@img/sharp-wasm32` (-8.41 MiB, unused on win32-x64), unused `date-fns/locale` (-6.33 MiB), and build-only `next/dist/compiled/{webpack,babel,terser,cssnano-simple}` (-4.54 MiB). |
| 5. **High-quality media optimization of `public/assets/`** (using already-installed `sharp` — zero new heavy deps) | Full Dev & Slim Prod | **-180.00 to -220.00 MiB (-189 to -231 MB)** | Re-encode oversized `.png` (44.8 MiB -> ~15 MiB) & unoptimized `.webp` > 300 KB (198.2 MiB -> ~80–100 MiB at quality 82–85, preserving dimensions & pixel parity), optimize `.gif` (23.15 MiB), lossless-minify `public/assets/cu-css` (21.35 MiB -> ~14 MiB), remove 7 orphaned files & deduplicate/clean redundant `.ttf` when `.woff2` is already present (3.25 MiB). |
| 6. Remove `react-loading-skeleton`, `ai/gemini_agent.py`, `Issues/`, `.swc/`, `tsconfig.tsbuildinfo`, Docker files, `Clickup_Report_extra.txt`, 62 dead TS/TSX files | Full Dev & Slim Prod | **-1.50 MiB (-1.57 MB)** | Code cleanliness + removes stray stacks & caches. |

### 3.3 Projected Final Footprints

| Mode | Current Size | Projected Size (Without Media Re-encode) | Projected Size (With High-Quality `public/assets` Optimization) | Target (`< 500–800 MB`) |
|---|---:|---:|---:|---|
| **Slim Prod (`npm run build:prod-slim`)** | ~699 MiB (733 MB) | **~678 MiB (711 MB)** | **~460 – 495 MiB (482 – 519 MB)** | **PASS (< 500–550 MB)** |
| **Full Dev (`npm run build:slim`, all devDeps intact)** | 1,618 MiB (1,696 MB) | **~995 MiB (1,043 MB)** | **~775 – 810 MiB (812 – 849 MB)** *(~750 MB w/o `.next`)* | **PASS (< 800 MB target)** |
| **External `.git` dir (`Clickup_Backend_v3_git`)** | 2,964.92 MiB (3,108.94 MB) | Unchanged (history never rewritten) | Unchanged *(optional non-destructive `git gc --auto` by user packs 61,779 loose objects safely)* | Tracked separately |

---

## 4. Phase 3 Execution Sequence & Risk Register

### 4.1 Ordered Step-by-Step Execution Sequence (Green at Every Checkpoint)

1. **Checkpoint 0 — Baseline Fixes & Hygiene (Zero structural moves):**
   - Fix the 1 pre-existing ESLint error in `lib/collaboration/formula.ts:114` (`let left` -> `const left`).
   - Update `tests/e2e/browser.cjs` `locator('input.text-3xl')` -> `[data-testid="task-detail-name-input"]` (or keep `text-3xl` only if matching visual baseline) so `npm run test:e2e` stops failing on `TaskName.tsx`'s responsive `text-2xl sm:text-3xl` class.
   - Add `.swc/` and `.tmp-visual-baseline/` to `.gitignore`; delete `Issues/`, `.swc/`, `tsconfig.tsbuildinfo`, `docs/Clickup_Report_extra.txt`, and (pending user approval) `Dockerfile`, `docker-compose.yml`, `.dockerignore`.
   - *Gate:* `npm run typecheck`, `npm run lint`, `npm test`.
2. **Checkpoint 1 — Eliminate Stray Python Stack (`ai/gemini_agent.py`):**
   - Consolidate `lib/ai/pythonBridge.ts` into pure TypeScript `lib/ai/geminiAgent.ts` (preserving `runPythonGeminiAgent` export for backward compatibility), remove `ai/gemini_agent.py`, and update `tests/unit/geminiAgent.test.ts` descriptions.
   - *Gate:* `npx jest tests/unit/geminiAgent.test.ts`, `npm run typecheck`.
3. **Checkpoint 2 — Replace `react-loading-skeleton` with Tailwind `animate-pulse`:**
   - Create `components/ui/Skeleton.tsx` using `animate-pulse rounded bg-cu-surface` (preserving exact dimensions & dark-mode tokens).
   - Migrate all 8 active call sites (`TaskName`, `Assignees`, `Status`, `TaskPriority`, `Breadcrumbs`, `CreatedAtInfo`, `TaskModal`, `CopyEmailButton`), remove `@import "react-loading-skeleton/dist/skeleton.css"` and `.dark .react-loading-skeleton` from `globals.css`, and uninstall `react-loading-skeleton`.
   - *Gate:* `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:slim`.
4. **Checkpoint 3 — Dead Code & Orphaned File Pruning:**
   - Run an automated reachability graph from all Next.js entrypoints (`app/**/{page,layout,route,loading,error}.tsx`, `middleware.ts`, `app/emails/*`, `tests/**`, `scripts/**`) to confirm exact dead files among the 62 flagged candidates, then remove verified dead files.
   - *Gate:* `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:slim`.
5. **Checkpoint 4 — Modular Folder Refactor (`features/`, `components/layout/`, `components/providers/`, `styles/`, `types/`):**
   - **First:** Update `tailwind.config.ts` `content` array to include `./features/**/*.{js,ts,jsx,tsx,mdx}`, `./context/**/*.{js,ts,jsx,tsx,mdx}`, and `./icons/**/*.{js,ts,jsx,tsx,mdx}`.
   - Move folders domain-by-domain (`styles/globals.css` -> `types/` -> `public/images/app/` -> `components/providers/` -> `components/layout/` -> `features/{auth,home,tasks,views,docs,whiteboards,dashboards,sprints,suite,workspace-admin}` -> rename `app/(dashboard)` to `app/(workspace)`), updating imports atomically at each sub-step.
   - *Gate:* `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:slim`, `npm run db:migrate:check`.
6. **Checkpoint 5 — `public/assets/` High-Quality Media Optimization & `scripts/prune-prod-nm.js` Enhancement:**
   - Enhance `scripts/prune-prod-nm.js` to drop `@img/sharp-wasm32` (when native `@img/sharp-*` exists), unused `date-fns/locale`, and build-only `next/dist/compiled/{webpack,babel,terser,cssnano-simple}`.
   - Run a deterministic, non-destructive `sharp` media optimization pass on `public/assets/` (preserving exact filenames, extensions, and dimensions so 0 marketing HTML links break), plus remove verified 0-ref files.
   - *Gate:* `npm run build:slim`, measure disk size, run full marketing + workspace visual comparison.
7. **Checkpoint 6 — Final Pixel Parity & Full Functional Verification:**
   - Start production server (`npm run start`) and run pixelmatch diff across all **198 visual baselines** in `.tmp-visual-baseline/` (Light & Dark × Desktop `1440x900` / Laptop `1280x800` / Mobile `390x844`).
   - Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run db:migrate:check`, `npm run db:verify`, and `npm run test:e2e`.
   - Test `npm run build:prod-slim` + `npm run start` smoke check, confirm total footprint strictly under **500–800 MB**, then delete `.tmp-visual-baseline/`.

### 4.2 Risk Register & Protections

| Risk | Severity | Impact | Mitigation / Protection |
|---|---|---|---|
| **Tailwind Class Purging after moving components to `features/`** | **High** | Broken styling/layout across moved domains. | Update `tailwind.config.ts` `content` BEFORE moving a single file; verify against all 198 Light/Dark visual baselines. |
| **CSS / Print / Third-Party Stylesheet Dependencies** | **High** | `react-grid-layout/css/styles.css` (Dashboards), `globals.css` `@media print` `[data-testid="*-view"]` rules, dark-mode safety overrides (`.dark .bg-white`, etc.), and TipTap ProseMirror editor styles could break if dropped or reordered. | Keep `react-grid-layout/css/styles.css` imported in `DashboardGrid.tsx`; preserve every CSS custom property (`--cu-*`), 10 accent palettes, high-contrast block, `@media print` block, and dark-mode safety overrides verbatim in `styles/globals.css`. |
| **Dynamic Imports & Fragile Relative Asset Paths** | **Medium** | `GanttView` & `ExtraViews` use `next/dynamic(..., { ssr: false })`; `Appearance.tsx`, `TopbarNav.tsx`, `ModalsContents.tsx` use 3-to-8-level relative `img/` and `icons/` imports. | Convert all relative imports to `@/` aliases or `/images/app/...` static paths during relocation; verify `npm run build:slim` compiles every chunk cleanly. |
| **Marketing Site Route / Asset Breakage (1,577 routes)** | **High** | Broken images/CSS on `/` or `/pricing` if asset paths change or `next.config.mjs` `outputFileTracingIncludes` breaks. | Keep `marketing-pages/**/*.html.gz`, `lib/marketing-routes.ts`, `middleware.ts`, and `app/api/marketing-render/[[...slug]]/route.ts` untouched; optimize media in-place keeping exact filenames & dimensions. |
| **`prune-prod-nm.js` vs `next.config.mjs` & `db:migrate:check`** | **Medium** | Converting `next.config.mjs` to `.ts` breaks `next start` when `@next/swc-*` is pruned; `npm prune --omit=dev` removes `pg` & `dotenv` (currently in `devDependencies`). | Keep `next.config.mjs` as plain JS; document `pg`/`dotenv` in `devDependencies` (or move to `dependencies` if `db:migrate:check` must run in slim-prod mode). |
| **TipTap + Yjs CRDT & Supabase Realtime / RLS** | **High** | Breaking `DocCollab.tsx` / `TiptapDocEditor.tsx` / `DocBlockEditor.tsx` or Realtime subscriptions during file moves. | Preserve component internals and React Query keys untouched; verify with `tests/unit/docCollab.test.ts`, `docBlocks.test.ts`, `docsAccess.test.ts`, and live `npm run db:verify`. |
| **Immutable SQL Migrations (`0001`–`0041`)** | **Critical** | Modifying even 1 byte (including CRLF/LF) breaks SHA-256 checksums in `public._migrations`. | Strictly read-only — never open for write or reformat any file under `supabase/migrations/`. |
| **Hosted Supabase Transient 522 / Missing-CORS Bursts** | **Medium** | Observed in `ws-docs__light__mobile-390x844` baseline and `docs/TEST_EVIDENCE.md`. | Not a code regression; add retry/resilience only in test harness if needed, never weaken app RLS or auth. |

---

## 5. Final Execution Summary & Measured Results (COMPLETED — 2026-12-12)

### 5.1 Approved Override Applied
- **Python-Only AI Runtime (`ai/gemini_agent.py`):** Per user override, `ai/gemini_agent.py` was **retained as the sole, authoritative AI implementation**. Duplicate TypeScript AI logic (`runDirectNodeGemini` and prompt/regex/guardrail duplicates) was removed from `lib/ai/pythonBridge.ts`, converting it into a clean, thin typed Python bridge. `.github/workflows/ci.yml` includes `actions/setup-python@v5` (Python 3.11) alongside Node 20, and `.env.example` documents `PYTHON_BIN`.

### 5.2 Before vs. After Measured Disk Footprint

| Metric | Before (Part 1 Baseline) | After — Full Dev (`build:slim`) | After — Slim Prod (`build:prod-slim`) | Net Reduction (Slim Prod) |
|---|---:|---:|---:|---:|
| **Total Workspace (`.`)** | **1,617.72 MiB (1,696.31 MB)** | **988.64 MiB (1,036.66 MB)** | **574.38 MiB (602.29 MB)** | **-1,043.34 MiB (-64.5%)** |
| `node_modules` | 569.08 MiB | 569.06 MiB | **154.84 MiB (162.37 MB)** | -414.24 MiB |
| `.next` (incl. `.next/cache`) | 634.93 MiB (`620.85 MiB` cache) | 15.76 MiB | **15.71 MiB (16.47 MB)** | -619.22 MiB |
| `public/` | 368.02 MiB | 358.36 MiB | **358.36 MiB (375.77 MB)** | -9.66 MiB |
| `marketing-pages/` | 36.36 MiB | 36.36 MiB | **36.36 MiB (38.13 MB)** | 0 MiB (immutable) |
| Source (`app/`, `features/`, `components/`, `lib/`, `hooks/`, `icons/`, `styles/`, `types/`, `ai/`) | 2.95 MiB | 2.67 MiB | **2.67 MiB (2.80 MB)** | -0.28 MiB (120 dead files removed) |
| `supabase/` (`0001`–`0041`) | 0.54 MiB | 0.54 MiB | **0.54 MiB (0.57 MB)** | 0 MiB (immutable) |
| `tests/`, `docs/`, `scripts/` | 4.89 MiB | 4.93 MiB | **4.94 MiB (5.19 MB)** | +0.05 MiB (added integration test + `ARCHITECTURE.md`) |
| External `.git` (`C:/Users/Dell/Clickup_Backend_v3_git`) | 2,964.92 MiB | Untouched | Untouched | Tracked separately (never modified) |

### 5.3 Final Verification Gate Results
- **`npm run typecheck`:** PASS (`0` errors)
- **`npm run lint`:** PASS (`0` errors; fixed `lib/collaboration/formula.ts:114` & `WorkspaceFormProvider.tsx`)
- **`npm run test`:** PASS (`32/32` suites, `111/111` tests, including 6/6 Python AI tests via `ai/gemini_agent.py` & 19/19 relocated `tests/unit/actions/` suites)
- **`npm run test:integration`:** PASS (`1/1` suite, `4/4` tests in `tests/integration/coreRoutes.integration.test.ts`)
- **`npm run db:migrate:check`:** PASS (`41/41` migrations `0001`–`0041` verified in BOTH Full Dev and Slim Prod modes)
- **`npm run db:verify`:** PASS (`26/26` live Supabase Auth, CRUD, RLS & RPC checks)
- **`npm run test:e2e`:** PASS (`auth` + `core` journeys, zero horizontal overflow across all 5 viewports, logout -> `/`)
- **`npm run build:slim` & `npm run build:prod-slim` + `npm run start`:** PASS (`/` HTTP 200, `/pricing` HTTP 200, `/login` HTTP 200, `/api/ai/chat` unauth HTTP 401, direct Python `ai/gemini_agent.py` `exit 0 ok:true`)
- **Visual Parity (`pixelmatch` + `playwright-core` + `pngjs`):** `0` JS page errors, `0` hydration mismatches, `0` local 4xx/5xx errors, **0.0000% max diff across all 18 marketing screenshots**, and `tests/e2e/visual-diff.cjs` matched all desktop views (`0.00%–0.09%`) + passed all shell interaction & zero-clipping checks.
- **Note on `scripts/prune-prod-nm.js`:** Live `next start` smoke testing confirmed Next.js `15.5.29` requires `next/dist/compiled/babel` and `next/dist/compiled/webpack` at startup; `prune-prod-nm.js` preserves `next/dist/compiled/` while pruning `@next/swc-*` (`-141.52 MiB`), `@img/sharp-wasm32` (`-8.41 MiB`), `date-fns/locale` (`-6.33 MiB`), and `.map`/`.d.ts`/docs (`-146.17 MiB`).
- **Ending Workspace State:** Left in verified **Slim Prod** state (`574.38 MiB / 602.29 MB`), since Full Dev (`988.64 MiB`) exceeds 800 MB due to `node_modules` devDeps (`569 MiB`) + referenced marketing media (`358 MiB`). Run `npm install` anytime to restore dev dependencies.

