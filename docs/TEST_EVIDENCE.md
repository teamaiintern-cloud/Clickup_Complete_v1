# ClickUp Replica — Test & Verification Evidence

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
