-- 0050_ai_brain_memory.sql
-- Short-Term (thread conversations) and Long-Term (cross-session user & workspace facts)
-- memory storage for the Python LangGraph + LangChain ClickUp Brain system.
--
-- Security guarantees:
--   - Zero USING (true) / WITH CHECK (true) policies.
--   - All rows strictly scoped to workspace membership and auth.uid().
--   - Existing migrations 0001-0049 remain immutable.

-- ---------------------------------------------------------------
-- 1. Short-Term Memory: Persisted Chat Threads & Messages
-- ---------------------------------------------------------------
create table if not exists public.ai_chat_threads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  summary text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_chat_threads_title_len check (char_length(btrim(title)) between 1 and 200),
  constraint ai_chat_threads_summary_len check (char_length(summary) <= 4000)
);

create index if not exists ai_chat_threads_ws_user_updated_idx
  on public.ai_chat_threads (workspace_id, user_id, updated_at desc);

drop trigger if exists ai_chat_threads_set_updated_at on public.ai_chat_threads;
create trigger ai_chat_threads_set_updated_at
  before update on public.ai_chat_threads
  for each row execute function public.set_updated_at();

create table if not exists public.ai_chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.ai_chat_threads(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  content text not null,
  agent_used text not null default 'Brain Assistant',
  action_cards jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint ai_chat_messages_role_check check (role in ('user', 'assistant', 'system')),
  constraint ai_chat_messages_content_len check (char_length(content) between 1 and 16000),
  constraint ai_chat_messages_agent_len check (char_length(agent_used) <= 80)
);

create index if not exists ai_chat_messages_thread_created_idx
  on public.ai_chat_messages (thread_id, created_at asc);

-- ---------------------------------------------------------------
-- 2. Long-Term Memory: Cross-Session User & Workspace Facts
-- ---------------------------------------------------------------
create table if not exists public.ai_long_term_memories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null default 'user',
  category text not null default 'general',
  content text not null,
  importance integer not null default 3,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_accessed_at timestamptz not null default now(),
  constraint ai_long_term_memories_scope_check check (scope in ('user', 'workspace')),
  constraint ai_long_term_memories_category_len check (char_length(btrim(category)) between 1 and 60),
  constraint ai_long_term_memories_content_len check (char_length(btrim(content)) between 1 and 2000),
  constraint ai_long_term_memories_importance_check check (importance between 1 and 5)
);

create index if not exists ai_long_term_memories_ws_user_idx
  on public.ai_long_term_memories (workspace_id, user_id, importance desc, updated_at desc);

create index if not exists ai_long_term_memories_fts_idx
  on public.ai_long_term_memories using gin (to_tsvector('english', content));

drop trigger if exists ai_long_term_memories_set_updated_at on public.ai_long_term_memories;
create trigger ai_long_term_memories_set_updated_at
  before update on public.ai_long_term_memories
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------
-- 3. Strict Row-Level Security Policies (Zero USING (true))
-- ---------------------------------------------------------------
alter table public.ai_chat_threads enable row level security;
alter table public.ai_chat_messages enable row level security;
alter table public.ai_long_term_memories enable row level security;

revoke all on table public.ai_chat_threads from anon, authenticated;
revoke all on table public.ai_chat_messages from anon, authenticated;
revoke all on table public.ai_long_term_memories from anon, authenticated;

grant select, insert, update, delete on table public.ai_chat_threads to authenticated;
grant select, insert, delete on table public.ai_chat_messages to authenticated;
grant select, insert, update, delete on table public.ai_long_term_memories to authenticated;

-- ai_chat_threads: strict owner + workspace membership isolation
drop policy if exists ai_chat_threads_select on public.ai_chat_threads;
create policy ai_chat_threads_select on public.ai_chat_threads
  for select to authenticated
  using (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  );

drop policy if exists ai_chat_threads_insert on public.ai_chat_threads;
create policy ai_chat_threads_insert on public.ai_chat_threads
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  );

drop policy if exists ai_chat_threads_update on public.ai_chat_threads;
create policy ai_chat_threads_update on public.ai_chat_threads
  for update to authenticated
  using (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  )
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  );

drop policy if exists ai_chat_threads_delete on public.ai_chat_threads;
create policy ai_chat_threads_delete on public.ai_chat_threads
  for delete to authenticated
  using (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  );

-- ai_chat_messages: strict ownership via thread
drop policy if exists ai_chat_messages_select on public.ai_chat_messages;
create policy ai_chat_messages_select on public.ai_chat_messages
  for select to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.ai_chat_threads t
      where t.id = thread_id
        and t.user_id = auth.uid()
        and t.workspace_id = workspace_id
        and t.workspace_id in (select public.current_workspace_ids())
    )
  );

drop policy if exists ai_chat_messages_insert on public.ai_chat_messages;
create policy ai_chat_messages_insert on public.ai_chat_messages
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.ai_chat_threads t
      where t.id = thread_id
        and t.user_id = auth.uid()
        and t.workspace_id = workspace_id
        and t.workspace_id in (select public.current_workspace_ids())
    )
  );

drop policy if exists ai_chat_messages_delete on public.ai_chat_messages;
create policy ai_chat_messages_delete on public.ai_chat_messages
  for delete to authenticated
  using (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
  );

-- ai_long_term_memories: user-scoped memories are private to auth.uid();
-- workspace-scoped memories are readable by workspace members and editable/deletable by author or Owner/Admin.
drop policy if exists ai_long_term_memories_select on public.ai_long_term_memories;
create policy ai_long_term_memories_select on public.ai_long_term_memories
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (
      user_id = auth.uid()
      or scope = 'workspace'
    )
  );

drop policy if exists ai_long_term_memories_insert on public.ai_long_term_memories;
create policy ai_long_term_memories_insert on public.ai_long_term_memories
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and (
      scope = 'user'
      or public.can_write_workspace(workspace_id)
    )
  );

drop policy if exists ai_long_term_memories_update on public.ai_long_term_memories;
create policy ai_long_term_memories_update on public.ai_long_term_memories
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (
      user_id = auth.uid()
      or (scope = 'workspace' and public.is_workspace_admin(workspace_id))
    )
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
    and (
      user_id = auth.uid()
      or (scope = 'workspace' and public.is_workspace_admin(workspace_id))
    )
  );

drop policy if exists ai_long_term_memories_delete on public.ai_long_term_memories;
create policy ai_long_term_memories_delete on public.ai_long_term_memories
  for delete to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (
      user_id = auth.uid()
      or (scope = 'workspace' and public.is_workspace_admin(workspace_id))
    )
  );
