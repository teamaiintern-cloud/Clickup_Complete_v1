# ClickUp Replica — Feature Matrix (52 Categories / Free & Paid)

Status key:
- **Implemented** / **COMPLETE_VERIFIED**: Backed by live Supabase Auth/Postgres/RLS and verified in UI/tests.
- **Partial** / **PARTIAL**: Core path implemented and verified; remaining sub-features stay unfinished.
- **Not Yet Implemented**: Routed to an honest "Not Yet Implemented" hub/status page (no fake mockups).
- **BLOCKED_EXTERNAL**: Waiting on an external system this repo does not run.

## Current Prompt 1–6 Chat 4 scope summary

- **VERIFIED: 42 in-scope categories** from the earlier gate, plus the hubs below that now read and write Supabase.
- **PARTIAL: 0** in the earlier gate.
- **BLOCKED_EXTERNAL:** live video (no TURN/SFU key), live email, live browser push, and live AI when no provider key is set. In-app preferences and the sample AI label stay available.
- **App Center** at `/[id]/apps` stores a workspace connection row when Add is clicked. It does not call Dropbox, Google, Slack, or any other outside API. Custom MCP saves a name and URL.

| # | Category | Tier | Current Status | Notes / Backing Route or Table |
|---|---|---|---|---|
| 1 | Email/Password Authentication | Free Forever | Implemented | `/login`, `/signup`, Supabase Auth |
| 2 | Google OAuth & Email Confirmation | Free Forever | Implemented | `/auth/callback`, `/auth/confirm`, `/auth/error` |
| 3 | Session Refresh & Route Middleware | Free Forever | Implemented | `middleware.ts`, `@supabase/ssr` |
| 4 | Idempotent User Bootstrap | Free Forever | Implemented | `public.bootstrap_current_user()` |
| 5 | Workspaces & Multi-Workspace Switching | Free Forever | Implemented | `public.workspaces`, Workspace Switcher |
| 6 | Workspace Roles (Admin / Member / Guest) | Free Forever / Business | Implemented | `public.workspace_members`, RLS helpers |
| 7 | Member Invitations & Onboarding | Free Forever | Implemented | `public.invitations`, `accept_workspace_invitation` |
| 8 | User Profile & Account Settings | Free Forever | Implemented | `/[id]/setting/profile`, `public.profiles` |
| 9 | Self-Service Account Deletion | Free Forever | Implemented | `public.delete_current_user()` |
| 10 | Workspace People Management | Free Forever | Implemented | `/[id]/setting/users`, `list_workspace_profiles` |
| 11 | Spaces Hierarchy & Customization | Free Forever | Implemented | `public.spaces`, Sidebar Spaces tree (create, rename, duplicate, reorder, archive/restore) |
| 12 | Space Privacy Controls | Business / Enterprise | COMPLETE_VERIFIED | `spaces` / `folders` / `lists` privacy plus `container_access` and private-task RLS. `runGapFlow` grants and revokes a member through the real UI and verifies task visibility changes in Postgres |
| 13 | Folders Hierarchy | Free Forever | Implemented | `public.folders` (`parent_folder_id` subfolders, colors, inline CRUD, duplicate, drag/reorder, archive/restore) |
| 14 | Lists Hierarchy | Free Forever | Implemented | `public.lists` (`folder_id` + folderless Lists, owner/priority/info metadata, `task_lists` TIML, reorder, archive/restore) |
| 15 | Tasks CRUD & Persistence | Free Forever | Implemented | `public.tasks`, `custom_id` (`CU-N`), tags (`tags`/`task_tags`, `TagManagerModal`), watchers (`task_watchers`), duplicate/move/copy/merge, `is_private`, recurrence, `BulkActionToolbar`, Archive & Trash |
| 16 | Subtasks CRUD & Persistence | Free Forever | Implemented | `public.subtasks` (`parent_subtask_id` nested subtasks tree, per-subtask estimates, `TaskLifecyclePanels`) |
| 17 | Task Statuses (To do / In Progress / Completed) | Free Forever | Implemented | `tasks.status` + `public.custom_statuses` & status groups (`open`/`active`/`done`/`closed`), `StatusManagerModal`, `EditStatus`, `StatusBadge` |
| 18 | Task Priorities (Urgent / High / Normal / Low) | Free Forever | Implemented | `tasks.priority`, `PriorityIcon`, `BulkActionToolbar` |
| 19 | Task Assignees (Multi-Assignee) | Free Forever | Implemented | `public.task_assignees`, `EditAssignee`, `BulkActionToolbar` |
| 20 | Task Due Dates & Scheduling | Free Forever | Implemented | `tasks.start_date`, `tasks.due_date`, `duration_minutes`, relative date helpers (`Today`/`Tomorrow`/`+3d`/`+1w`) |
| 21 | Time Estimates | Unlimited | Implemented | `tasks.time_estimate_minutes` / `subtasks.time_estimate_minutes` + live nested subtask rollup (`computeTimeEstimateRollup`) |
| 22 | Task Ordering / Positioning | Free Forever | Implemented | `position` reordering on spaces/folders/lists/tasks, `favorites`, `recents`, and `sidebar_sections` |
| 23 | Home Hub (My Work & Assigned) | Free Forever | COMPLETE_VERIFIED | `HomeBoard.tsx` reads Recents, My Work, favorites, priorities, the personal list, assigned comments, agenda, and reminders from the route workspace. `runGapFlow` rejects another same-user workspace; `runCloseFlow` adds a priority |
| 24 | List View & Group Collapsing | Free Forever | COMPLETE_VERIFIED | `/[id]/l/[projectId]` reads `tasks`. Inline rename, status groups, saved views, status/priority/search filters, sort, and group-by persist through `saved_views` and the task row |
| 25 | Board (Kanban) View | Free Forever | COMPLETE_VERIFIED | `BoardView.tsx` writes `tasks.status` and `tasks.position`, restores the previous order when the write fails, and renders subgroup sections. WIP reads `saved_views.config.wip`. Existing views E2E moves a card |
| 26 | Calendar View | Free Forever | COMPLETE_VERIFIED | `CalendarView.tsx` supports month/week/day/agenda, local-hour drops, date create/drag/resize, overdue and unscheduled tasks. `runCloseFlow` verifies an empty-day create and a 12:00 to 13:00 persisted drop |
| 27 | Gantt View | Unlimited | COMPLETE_VERIFIED | `GanttView.tsx` saves day/week/month/quarter zoom, highlights critical-path bars, writes `tasks.baseline_start` and `tasks.baseline_due`, shows slack, and shades weekends. `criticalPath`, `slackDays`, and `nextWeekday` pass in `tests/unit/viewState.test.ts` |
| 28 | Table View | Unlimited | COMPLETE_VERIFIED | `TableView.tsx` inline name, due date, custom-field cells, sticky name cells, column width, and a visible page range. `runFinishFlow` edits a custom-field cell |
| 29 | Timeline, Workload & Team Views | Unlimited / Business | COMPLETE_VERIFIED | `ExtraViews.tsx` persists hour/day/week scales, assignee/status/priority swimlanes, points/time measure, capacity, working hours, Work by Day, PTO, and Team capacity through `saved_views` / `user_workspace_settings`; `E2E_FILTER=views` verifies reload persistence |
| 30 | Space Overview | Free Forever | COMPLETE_VERIFIED | `/[id]/o/[workspaceId]` reads the Supabase Space header, Folders & Lists directory, status breakdown, recent tasks, and Docs; `E2E_FILTER=parity` passes |
| 31 | Global Search & Command Trigger | Free Forever | COMPLETE_VERIFIED | Active-workspace search covers Tasks, Subtasks, Comments, Docs/page text, Lists, Spaces, and People. `runGapFlow` rejects same-user second-workspace results and exercises Create Task/Doc/Reminder, theme, and workspace commands |
| 32 | Quick-Create Modal (`+ New`) | Free Forever | COMPLETE_VERIFIED | `ItemModal.tsx` creates Tasks, Docs, Lists, Reminders, and Whiteboards in Supabase. `E2E_FILTER=parity` and `runGapFlow` verify real creation; unbuilt Chat/Dashboard tabs stay honest |
| 33 | AppRail & Collapsible/Resizable Sidebar | Free Forever | Implemented | Three regions: 64px black rail, 256px white sidebar, main with a 48px header. Home rows, Create, Spaces, and Channels stay in the sidebar. Docs, dashboards, and App Center categories replace that sidebar on those routes. Customize still saves in `user_workspace_settings.nav_layout`. |
| 34 | Theme Mode & Accent Colors | Free Forever | COMPLETE_VERIFIED | `ThemeProvider` Light/Dark, 8 accents, and high contrast remain synced with Profile/Settings. Fresh E2E captures Home/List, task detail, and whiteboards in both themes |
| 35 | Inbox & Notifications | Free Forever | COMPLETE_VERIFIED | `/[id]/inbox` covers split-pane preview, read state, snooze, clear, restore, deep links, Realtime count, mute (`inbox_mutes`), focus mode, and persisted preference toggles (`notify_in_app`, `notify_email`, `notify_push` in `user_workspace_settings`, verified in `E2E_FILTER=parity`); external email/push delivery is `BLOCKED_EXTERNAL` (no SMTP/VAPID provider keys configured) |
| 36 | Docs & Wikis | Free Forever | COMPLETE_VERIFIED | The doc list is in the shell sidebar. The doc page keeps the page tree on the left, the cover and editor in the center, and comments on the right. New Doc inserts a row and opens it. A private doc stays hidden from a second member |
| 37 | Dashboards & Reporting Widgets | Free Forever / Unlimited | Implemented | A workspace member can insert a dashboard with their own `created_by`. The sidebar lists dashboards. Main shows status, assignee, and open-task cards from real tasks, plus Add card. Drag order reloads. A private dashboard is hidden from a second member |
| 38 | Whiteboards | Free Forever / Unlimited | COMPLETE_VERIFIED | Hub and canvas persist the Chat 4 tools. Task and doc embeds, sticky-to-task conversion, and mind maps at `/[id]/mindmaps` now read and write Supabase |
| 39 | Pulse (Team Activity) | Unlimited | Implemented | `/[id]/pulse` reads `task_activity` and Supabase presence |
| 40 | Goals & OKRs | Business | Implemented | `/[id]/goals` stores folders, owners, deadlines, and number, currency, true/false, task, and milestone targets. Completing a linked task updates progress |
| 41 | Timesheets & Native Time Tracking | Business | Implemented | Header and task timers, one open timer per user, manual entries, week grid, submit/approve/reject. Approved rows are blocked for non-admins in RLS. CSV export. Sprints live at `/[id]/sprints` |
| 42 | Chat & Direct Messages | Free Forever | Implemented | `/[id]/chat` stores channels, DMs, groups, list channels, messages, threads, files, and presence. A private channel is hidden from a non-member. Both members can read a public channel message after reload. SyncUp does not fake video. Live media is BLOCKED_EXTERNAL |
| 43 | Assigned Comments & Task Comments | Free Forever | COMPLETE_VERIFIED | Task detail supports rich text, threads, reactions, real user/task/Doc mentions, assigned resolve/reopen, conversion, entitled scheduling, activity, and Realtime. `runCollaborationFlow` verifies author persistence, second-browser delivery, XSS rejection, comment anchors, and outsider denial |
| 44 | Notepad | Free Forever | COMPLETE_VERIFIED | `notepads` is one row per user and workspace. `runDocsFlow` reloads the owner's note and the other user does not see it |
| 45 | Reminders | Free Forever | COMPLETE_VERIFIED | Personal/delegated reminders persist recurrence, complete/snooze/reschedule/delete, real task/comment links, and private attachments (`0023`). `runGapFlow` verifies a linked reminder and downloaded file after reload; `db:verify` rejects cross-workspace links and unassigned reads |
| 46 | Clips (Screen/Audio Recording) | Free Forever | Implemented | `/[id]/clips` records in the browser, uploads to the private `clips` bucket, and attaches the clip to a task |
| 47 | Forms | Unlimited | Implemented | `/[id]/forms` writes a public form. `/f/[token]` creates a task in the chosen list |
| 48 | Custom Fields | Unlimited | COMPLETE_VERIFIED | `custom_field_definitions` / values / options implement all requested field types, manager controls, scoping, safe formulas, rollups, voting/signature, and calculations. Live verification and the collaboration/views journeys cover persistence, formulas, and denial |
| 49 | Automations & Workflows | Free Forever / Business | Implemented | `/[id]/automations` stores trigger, conditions, and actions. Task create and status change assign a user and add an inbox row. A transaction guard stops loops |
| 50 | Checklists, Dependencies & Attachments | Free Forever / Business | COMPLETE_VERIFIED | Checklists, nested subtasks, cycle-safe Blocking/Waiting On/Linked Tasks, real Linked Doc IDs, warnings, and date remapping persist. Private `task-attachments` supports validated uploads, signed downloads, versions, proofing, and cleanup; browser and live RLS checks pass |
| 51 | ClickUp Brain / AI Assistant | Paid Add-on | BLOCKED_EXTERNAL | `/[id]/ai` summarizes a task the caller can read. Without an AI key the response is labeled sample, no API key |
| 52 | Enterprise Audit Logs, SAML SSO & SCIM | Enterprise | Implemented | `/[id]/people` stores audit rows, custom roles, and a plan value for Free, Core, Business, and Enterprise. It does not charge a card. SAML and SCIM are not connected |

## Prompt 1–5 catch-up items

These rows are the specific gaps from `docs/PROMPT_1_5_GAPS.md`. A category row above stays partial when only one path in that category is verified.

| Item | Status | Notes |
|---|---|---|
| Custom field manager and all editable field types | COMPLETE_VERIFIED | Already present; not rewritten |
| Comment edit and delete | COMPLETE_VERIFIED | Already present; not rewritten |
| Attachment download-all, MIME and size checks, storage rollback | COMPLETE_VERIFIED | Already present; not rewritten |
| Doc mention Not Yet Implemented message | COMPLETE_VERIFIED | Part 2 replaced that message with a doc link. `runEditorFlow` inserts `doc-mention-doc` |
| Private space, folder, and list task hiding | COMPLETE_VERIFIED | `container_access` plus task SELECT denies ungranted reads. The privacy modal’s user-scoped Grant/Revoke controls were exercised in `E2E_FILTER=gaps`, with Postgres visibility checked after both actions |
| Saved view reorder, delete, favorite, visibility, and icon | COMPLETE_VERIFIED | `ViewGapBar.tsx` persists ordering, favorite, visibility, and icon. `runCloseFlow` uses the route workspace’s exact `MEMBER` role, disables protected controls after reload, and proves a direct second-user PATCH is denied |
| Revocable share and https embed | COMPLETE_VERIFIED | `/share/[token]` stays. `ExtraViews.tsx` frames that token and restores `saved_views.config.embedUrl` |
| AND/OR filter rules, saved filters, Me mode, closed tasks, subtask display | COMPLETE_VERIFIED | `applyViewQuery` in `lib/views/viewState.ts`. The Me-mode and OR/hide-closed tests pass. `runFinishFlow` adds a status rule and turns Me mode on. Named filters live in `saved_filters` |
| Multi-column sort, subgrouping, column show/hide/resize | COMPLETE_VERIFIED | Two sort levels persist in `saved_views.config.sorts`. `BoardView.tsx` renders `board-subgroup`. `TableView.tsx` sticks the name cell and stores column width |
| CSV export and print | COMPLETE_VERIFIED | `tasksToCsv` includes assignees, tags, and extra columns. The Points column assertion passes. `app/globals.css` print rules show the current view |
| Board WIP warning and failed-drag restore | COMPLETE_VERIFIED | `BoardView.tsx` reads `saved_views.config.wip` and restores the previous task order when `persistTaskPlacement` throws |
| Table custom fields and page range | COMPLETE_VERIFIED | `TableView.tsx` edits text, number, date, checkbox, and dropdown through `upsertFieldValue`. `runFinishFlow` fills a custom-field cell and shows `table-range` |
| Calendar day, agenda, overdue, create, drag, and resize | COMPLETE_VERIFIED | `CalendarView.tsx`. `runFinishFlow` opens `calendar-overdue` and clicks `calendar-create` |
| Gantt zoom, critical path, baseline, slack, weekends | COMPLETE_VERIFIED | `GanttView.tsx` highlights critical bars, draws `gantt-baseline`, shows slack days, and shades `gantt-weekend`. Unit tests cover `criticalPath`, `slackDays`, and `nextWeekday` |
| Timeline, Workload, Team, Everything, Activity, Embed | COMPLETE_VERIFIED | `ExtraViews.tsx` persists Timeline scale/lanes and Workload measure/capacity/hours/PTO, renders Team members, and scopes Everything/Map to the route workspace. Saved-view writes merge into the latest cached config instead of dropping prior options |
| Map from the location custom field | COMPLETE_VERIFIED | `ExtraViews.tsx` `MapView` reads `custom_field_values` for `field_type = location`. Coordinates render `map-marker`. An address stays on `map-address` |
| Home priorities, personal list, assigned comments, agenda | COMPLETE_VERIFIED | `HomeBoard.tsx` with `personal_priorities`, `ensurePersonalList`, `comments.assignee_id`, and separate Today and Upcoming sections |
| Inbox mute and focus mode | COMPLETE_VERIFIED | `muteInboxTask` writes `inbox_mutes`. `record_inbox_item` skips assignment and mention for a muted task. `importantInboxSuppressed` passes. `runFinishFlow` clicks `inbox-mute`. Focus mode is `user_workspace_settings.focus_mode` |
| Personal and delegated reminders | COMPLETE_VERIFIED | `HomeBoard.tsx` wires complete/snooze/reschedule/delete and real links/files. `runGapFlow` verifies task/comment deep links and attachment bytes after reload; RLS denies unassigned and cross-workspace access |
| Search type, assignee, recent searches, keyboard | COMPLETE_VERIFIED | Search includes Docs plus subtask/comment/person filters, assignee filtering, recent searches, keyboard navigation, and working quick commands. `runGapFlow` verifies active-workspace isolation |
| Email and browser push | BLOCKED_EXTERNAL | Preference toggles (`notify_in_app`, `notify_email`, `notify_push`) persist in `user_workspace_settings` (`0019_repair_and_parity.sql`); external email/push delivery blocked without SMTP/VAPID credentials |
| Docs | COMPLETE_VERIFIED | Hub, permissions, nested templates, Notepad, block editor, exports, Yjs collaboration, presence, versions, synced blocks, and Sheets are covered by Docs/editor/sync journeys. Whiteboards are implemented only through Chat 4; Chat 5/6 features are excluded |
