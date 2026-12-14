# Parity gaps

Saved pages in `downloaded_pages` set layout. Features that already save to Supabase stay. Status is MATCH, PARTIAL, or MISSING.

| Item | Status | Notes |
|---|---|---|
| Inbox | MATCH | `/[id]/inbox` reads and writes inbox rows. Shell is rail, sidebar, main. |
| Replies | MATCH | `/[id]/replies` filters mention and reply rows. |
| Assigned Comments | MATCH | `/[id]/assigned` lists assigned comments. |
| Create with AI | MATCH | Create menu opens Task, Doc, Whiteboard, Reminder, Chat, Dashboard, and Goal. AI stays labeled not connected without a key. |
| Posts | MATCH | `/[id]/posts` (`features/posts/PostsHub.tsx`, `0052`) provides a full team communication hub with Pinned Highlights (Owner/Admin RBAC trigger), category pills, search/sort, Markdown composer + preview, Space/List linking, interactive emoji reactions, threaded Realtime comments, and live `post_comment` Bell notifications. |
| Meetings | MATCH | `/[id]/meetings` supports scheduling (date/time, duration, agenda, linked Space, member invitees with live `meeting_invite` notifications), live Realtime multi-user RSVPs (`Going`/`Maybe`/`Declined` with summary counts), Host/Admin Edit/Reschedule/End/Delete RBAC (`0052`), collaborative notes, Action Item → Assigned Task conversion, and `/[id]/syncup/[meetingId]` multi-peer-safe live presence + in-room chat. External TURN/SFU relay remains honestly labeled. |
| My Tasks | MATCH | `/[id]/my-tasks` provides a 6-tab ClickUp My Tasks hub (Assigned to Me, Today & Overdue, LineUp, Personal List, Assigned Comments, Reminders) with search/filter/sort/Group By, inline CRUD, and Task Detail Modal. |
| Personal List | MATCH | Owner-only RLS Private Personal List accessible in both Home and My Tasks with inline quick-add. |
| Ask AI & Skills | MATCH | `/[id]/ai` and `/[id]/skills` run natively in 100% TypeScript `@langchain/langgraph` (`lib/ai/brain/`, single-shot Netlify deploy), dynamically sync `gemini-3.5-flash-lite` via `GET /api/ai/chat`, stream live via SSE (`/api/ai/chat/stream`), enforce Smart Context-Aware Scope Guardrail (`lib/ai/brain/scope.ts`) & anti-hallucination write grounding, parse natural dates & multi-day Gantt timelines (`?view=gantt`) with Zod primary extraction + strict DB read-back + instant TanStack Query cache invalidation (`lib/ai/cacheInvalidation.ts`), track active thread entities for full follow-up CRUD & retries across Tasks/Whiteboards/Dashboards/Docs, query Supabase `pgvector` RAG (`42` embedded chunks via pure Node.js `npm run ai:ingest`), persist Short-Term Threads & Long-Term Brain Memory (`0050`), and enforce 3-tier RBAC. |
| Upgrade & Billing | MATCH | `/[id]/upgrade` displays ONLY the Free Forever ($0/mo) showcase and 6-card Included Services grid (paid tiers & comparison table completely removed; zero click errors). |
| Labs & Pulse | REMOVED | Permanently removed from routes, rail, sidebar, More hub, middleware, and Supabase helpers (`404` on `/[id]/labs` and `/[id]/pulse`). |
| All Channels | MATCH | Sidebar Channels and `/[id]/chat` list channels the member can read. |
| Chat Activity | MATCH | Channel messages and task activity reload from Postgres. |
| Drafts & Sent | MATCH | Chat messages the user posts are stored and readable after reload. |
| General | MATCH | A public channel is visible to both workspace members. |
| Spaces | MATCH | Folder and list create, reorder, archive, and restore stay on the space tree. Archive & Trash stays under Spaces. |
| List Project 1 | MATCH | List, Board, Calendar, and Table share the list tasks and top bar, with clean task names (no inline `CU-` prefix), timezone-safe Start/Due dates, and interactive `TimeEstimateControl` + live rollups. |
| List All Tasks | MATCH | `/[id]/all-tasks` reads workspace tasks. |
| Planner | MATCH | `/[id]/planner` day and week hours save a task due date. |
| Teams | MATCH | `/[id]/teams` and `/[id]/teams/[teamId]` enforce Owner/Admin management (read-only for Employees), Team Lead designation, member notifications, capacity tracking, and AI standups. |
| Dashboards | MATCH | Sidebar lists dashboards. Main holds cards and Add card. Insert allows the signed-in member. |
| Dashboard1 | MATCH | Status, assignee, and open-task cards use workspace tasks. Drag order reloads. Private dashboards stay hidden. |
| Docs Home | MATCH | Doc list is in the sidebar. New Doc inserts a row and opens it. |
| Sheets | MATCH | `/[id]/sheets` reads and writes sheet rows. |
| Forms | MATCH | `/[id]/forms` and `/f/[token]` create a task. |
| Whiteboards | MATCH | Full enterprise infinite canvas (11 shapes incl. Hexagon, magnetic ports, live 60fps re-routing Straight/Curved/Elbow connectors, Start/End markers, double-click labels, alignment guides, marquee select, 8-point resize, Shift-15° rotate, smooth pen, templates, SVG/PNG/PDF export, Supabase persistence). |
| New Direct Message | MATCH | Chat creates a private DM. A non-member cannot read a private channel. |
| Navigation customize | MATCH | Pin, hide, and reorder save per user. Home stays pinned. Folder and list actions stay. |
| Create menu | MATCH | Task, Doc, Whiteboard, Reminder, Chat, Dashboard, and Goal each create a record. |
| Inbox, replies, assigned comments, reminders, search | MATCH | Those routes and the top search read the active workspace. |
| Docs pages and collaboration | MATCH | Page tree, cover, editor, and comments. Permissions, share, templates, notepad, slash commands, mentions, export, versions, synced blocks, and Sheets persist. |
| Planner | MATCH | Day and week planner writes task dates. |
| Chat | MATCH | Channels, DMs, threads, reactions, unread, and create-task-from-message persist. Private channels are hidden from non-members. |
| Whiteboards, mind maps, forms, clips, goals, timer, timesheets | MATCH | Each writes Supabase. Approved time stays locked for non-admins. Clips use the private bucket. |
| Dashboards insert and privacy | MATCH | `0027_dashboard_access.sql` allows a member insert when `created_by` is that user. Private dashboards are hidden until access is granted. |
| Automations, templates, people, guests, ClickApps, milestones, task tray | MATCH | Connected visual flow builder (12 triggers, Space/Folder/List scope, AND/OR conditions, 11 chained actions w/ relative due dates & variables, KPI strip, 12 templates, Dry-Run preview, live Postgres execution triggers `0044`/`0045`, expandable Before/After Activity Log). Guest write stays denied. |
| App Center | MATCH | Install opens App Center. Categories are in the sidebar. All Apps, Disconnected, Connected, search, and Add stay in main. Add stores a local connection only. |
| Live video, email, push, and AI | MATCH | Labeled not connected when no key is set. No fake video stream. |
| Shell | MATCH | Black 64px rail, white 256px sidebar, main with a 48px header. Home rows keep the saved order. Hover is `#f0f1f3`. Page fade is 150ms. Sidebar width animates in 200ms. |
| Task page | MATCH | Description and fields use 70 percent. Activity, comments, and the comment box use the right 30 percent. |
