# Parity gaps

Saved pages in `downloaded_pages` set layout. Features that already save to Supabase stay. Status is MATCH, PARTIAL, or MISSING.

| Item | Status | Notes |
|---|---|---|
| Inbox | MATCH | `/[id]/inbox` reads and writes inbox rows. Shell is rail, sidebar, main. |
| Replies | MATCH | `/[id]/replies` filters mention and reply rows. |
| Assigned Comments | MATCH | `/[id]/assigned` lists assigned comments. |
| Create with AI | MATCH | Create menu opens Task, Doc, Whiteboard, Reminder, Chat, Dashboard, and Goal. AI stays labeled not connected without a key. |
| Posts | MATCH | `/[id]/posts` stores posts. |
| Meetings | MATCH | `/[id]/meetings` stores meetings. SyncUp does not fake video. |
| My Tasks | MATCH | `/[id]/my-tasks` lists the signed-in user's tasks. |
| Personal List | MATCH | Personal list stays on the home data already saved for that user. |
| Ask AI | MATCH | `/[id]/ai` returns the sample label when no API key is set. |
| All Channels | MATCH | Sidebar Channels and `/[id]/chat` list channels the member can read. |
| Chat Activity | MATCH | Channel messages and task activity reload from Postgres. |
| Drafts & Sent | MATCH | Chat messages the user posts are stored and readable after reload. |
| General | MATCH | A public channel is visible to both workspace members. |
| Spaces | MATCH | Folder and list create, reorder, archive, and restore stay on the space tree. Archive & Trash stays under Spaces. |
| List Project 1 | MATCH | List, Board, Calendar, and Table share the list tasks and top bar. |
| List All Tasks | MATCH | `/[id]/all-tasks` reads workspace tasks. |
| Planner | MATCH | `/[id]/planner` day and week hours save a task due date. |
| Teams | MATCH | `/[id]/teams` reads people, teams, and workload. |
| Dashboards | MATCH | Sidebar lists dashboards. Main holds cards and Add card. Insert allows the signed-in member. |
| Dashboard1 | MATCH | Status, assignee, and open-task cards use workspace tasks. Drag order reloads. Private dashboards stay hidden. |
| Docs Home | MATCH | Doc list is in the sidebar. New Doc inserts a row and opens it. |
| Sheets | MATCH | `/[id]/sheets` reads and writes sheet rows. |
| Forms | MATCH | `/[id]/forms` and `/f/[token]` create a task. |
| Whiteboards | MATCH | Hub and canvas persist. |
| New Direct Message | MATCH | Chat creates a private DM. A non-member cannot read a private channel. |
| Navigation customize | MATCH | Pin, hide, and reorder save per user. Home stays pinned. Folder and list actions stay. |
| Create menu | MATCH | Task, Doc, Whiteboard, Reminder, Chat, Dashboard, and Goal each create a record. |
| Inbox, replies, assigned comments, reminders, search | MATCH | Those routes and the top search read the active workspace. |
| Docs pages and collaboration | MATCH | Page tree, cover, editor, and comments. Permissions, share, templates, notepad, slash commands, mentions, export, versions, synced blocks, and Sheets persist. |
| Planner | MATCH | Day and week planner writes task dates. |
| Chat | MATCH | Channels, DMs, threads, reactions, unread, and create-task-from-message persist. Private channels are hidden from non-members. |
| Whiteboards, mind maps, forms, clips, goals, timer, timesheets | MATCH | Each writes Supabase. Approved time stays locked for non-admins. Clips use the private bucket. |
| Dashboards insert and privacy | MATCH | `0027_dashboard_access.sql` allows a member insert when `created_by` is that user. Private dashboards are hidden until access is granted. |
| Automations, templates, people, guests, ClickApps, milestones, task tray | MATCH | Guest write stays denied. ClickApps, milestones, and the task tray persist. |
| App Center | MATCH | Install opens App Center. Categories are in the sidebar. All Apps, Disconnected, Connected, search, and Add stay in main. Add stores a local connection only. |
| Live video, email, push, and AI | MATCH | Labeled not connected when no key is set. No fake video stream. |
| Shell | MATCH | Black 64px rail, white 256px sidebar, main with a 48px header. Home rows keep the saved order. Hover is `#f0f1f3`. Page fade is 150ms. Sidebar width animates in 200ms. |
| Task page | MATCH | Description and fields use 70 percent. Activity, comments, and the comment box use the right 30 percent. |
