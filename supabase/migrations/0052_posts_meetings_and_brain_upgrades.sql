-- 0052_posts_meetings_and_brain_upgrades.sql
-- Additive schema & RBAC enhancements for:
--   1. Posts Team Communication Hub (title, category, is_pinned, space/list links,
--      emoji reactions, threaded comments, Owner/Admin pin guard, post_comment notifications).
--   2. Meetings & SyncUp multi-user RBAC guard (Host/Owner/Admin manage schedule & cancel;
--      members collaborate on notes/participants) + Realtime publication for live sync.
--
-- Security guarantees:
--   - Zero USING (true) / WITH CHECK (true) policies.
--   - All SECURITY DEFINER functions set search_path = '' and verify auth.uid().
--   - Migrations 0001-0051 remain strictly untouched.

-- ---------------------------------------------------------------
-- 1. Upgrade public.posts for structured team communication
-- ---------------------------------------------------------------
alter table public.posts
  add column if not exists title text not null default '',
  add column if not exists category text not null default 'Update',
  add column if not exists is_pinned boolean not null default false,
  add column if not exists space_id uuid references public.spaces(id) on delete set null,
  add column if not exists list_id uuid references public.lists(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'posts'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%category%'
  loop
    execute format('alter table public.posts drop constraint if exists %I', v_conname);
  end loop;
end $$;

alter table public.posts
  add constraint posts_category_check check (
    category in ('Announcement', 'Project Update', 'Discussion', 'Idea', 'Release Note', 'Update')
  );

create index if not exists posts_workspace_pinned_created_idx
  on public.posts (workspace_id, is_pinned desc, created_at desc);

-- Enforce Owner/Admin-only pinning on public.posts
create or replace function public.enforce_post_pin_rbac()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
begin
  if v_actor_id is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.is_pinned, false) = true and not public.is_workspace_admin(new.workspace_id) then
      raise exception 'Permission denied: only Workspace Owners and Admins can pin posts';
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    new.updated_at := pg_catalog.now();
    if coalesce(new.is_pinned, false) is distinct from coalesce(old.is_pinned, false)
       and not public.is_workspace_admin(new.workspace_id) then
      raise exception 'Permission denied: only Workspace Owners and Admins can pin or unpin posts';
    end if;
    return new;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_post_pin_rbac() from public, anon, authenticated;
grant execute on function public.enforce_post_pin_rbac() to postgres;

drop trigger if exists posts_enforce_pin_rbac on public.posts;
create trigger posts_enforce_pin_rbac
  before insert or update on public.posts
  for each row execute function public.enforce_post_pin_rbac();

-- Ensure Owner/Admin can update (pin/unpin) and delete any post while Employees manage their own
drop policy if exists posts_update on public.posts;
create policy posts_update on public.posts
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists posts_delete on public.posts;
create policy posts_delete on public.posts
  for delete to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

-- ---------------------------------------------------------------
-- 2. Post Reactions (interactive emoji toggles)
-- ---------------------------------------------------------------
create table if not exists public.post_reactions (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id, emoji),
  constraint post_reactions_emoji_len check (char_length(btrim(emoji)) between 1 and 16)
);

create index if not exists post_reactions_post_idx
  on public.post_reactions (post_id);

alter table public.post_reactions enable row level security;
revoke all on table public.post_reactions from anon, authenticated;
grant select, insert, delete on table public.post_reactions to authenticated;

drop policy if exists post_reactions_select on public.post_reactions;
create policy post_reactions_select on public.post_reactions
  for select to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.workspace_id in (select public.current_workspace_ids())
    )
  );

drop policy if exists post_reactions_insert on public.post_reactions;
create policy post_reactions_insert on public.post_reactions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.workspace_id in (select public.current_workspace_ids())
    )
  );

drop policy if exists post_reactions_delete on public.post_reactions;
create policy post_reactions_delete on public.post_reactions
  for delete to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.posts p
      where p.id = post_id
        and p.workspace_id in (select public.current_workspace_ids())
    )
  );

-- ---------------------------------------------------------------
-- 3. Post Comments (threaded replies per post)
-- ---------------------------------------------------------------
create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint post_comments_body_len check (char_length(btrim(body)) between 1 and 5000)
);

create index if not exists post_comments_post_created_idx
  on public.post_comments (post_id, created_at asc);

alter table public.post_comments enable row level security;
revoke all on table public.post_comments from anon, authenticated;
grant select, insert, update, delete on table public.post_comments to authenticated;

drop policy if exists post_comments_select on public.post_comments;
create policy post_comments_select on public.post_comments
  for select to authenticated
  using (workspace_id in (select public.current_workspace_ids()));

drop policy if exists post_comments_insert on public.post_comments;
create policy post_comments_insert on public.post_comments
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.workspace_id = workspace_id
    )
  );

drop policy if exists post_comments_update on public.post_comments;
create policy post_comments_update on public.post_comments
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists post_comments_delete on public.post_comments;
create policy post_comments_delete on public.post_comments
  for delete to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

-- ---------------------------------------------------------------
-- 4. Allow 'post_comment' in user_notifications & notify_workspace_member RPC
-- ---------------------------------------------------------------
alter table public.user_notifications
  drop constraint if exists user_notifications_kind_check;

alter table public.user_notifications
  add constraint user_notifications_kind_check check (
    kind in (
      'workspace_invite',
      'invite_accepted',
      'invite_declined',
      'task_assigned',
      'meeting_invite',
      'role_changed',
      'member_removed',
      'chat_mention',
      'team_added',
      'post_comment'
    )
  );

create or replace function public.notify_workspace_member(
  p_workspace_id uuid,
  p_recipient_id uuid,
  p_kind text,
  p_title text,
  p_body text default '',
  p_href text default '',
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_workspace_id is null or p_recipient_id is null then
    raise exception 'Workspace and recipient are required';
  end if;
  if not public._user_belongs_to_workspace(p_workspace_id, v_actor_id)
     or not public._user_belongs_to_workspace(p_workspace_id, p_recipient_id) then
    raise exception 'Permission denied: users must share workspace membership';
  end if;
  if p_kind not in ('task_assigned', 'meeting_invite', 'chat_mention', 'team_added', 'post_comment') then
    raise exception 'Unsupported notification kind';
  end if;
  if p_recipient_id = v_actor_id then
    return null;
  end if;

  insert into public.user_notifications (
    recipient_id, actor_id, workspace_id, kind, title, body, href, metadata
  ) values (
    p_recipient_id,
    v_actor_id,
    p_workspace_id,
    p_kind,
    pg_catalog.left(pg_catalog.btrim(p_title), 240),
    pg_catalog.left(coalesce(p_body, ''), 2000),
    pg_catalog.left(coalesce(p_href, ''), 500),
    coalesce(p_metadata, '{}'::jsonb)
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.notify_workspace_member(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.notify_workspace_member(uuid, uuid, text, text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------
-- 5. Meetings RBAC guard: Host/Owner/Admin edit schedule/cancel;
--    invitees/members collaborate freely on notes, transcript & participants
-- ---------------------------------------------------------------
create or replace function public.enforce_meeting_manage_rbac()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_can_manage boolean;
begin
  if v_actor_id is null then
    return new;
  end if;

  v_can_manage := (old.created_by = v_actor_id) or public.is_workspace_admin(old.workspace_id);

  if not v_can_manage then
    if new.title is distinct from old.title
       or new.starts_at is distinct from old.starts_at
       or new.duration_minutes is distinct from old.duration_minutes
       or new.agenda is distinct from old.agenda
       or new.space_id is distinct from old.space_id
       or new.list_id is distinct from old.list_id
       or (new.status is distinct from old.status and new.status = 'cancelled') then
      raise exception 'Permission denied: only the meeting host, Workspace Owner, or Admin can reschedule or cancel this meeting';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_meeting_manage_rbac() from public, anon, authenticated;
grant execute on function public.enforce_meeting_manage_rbac() to postgres;

drop trigger if exists meetings_enforce_manage_rbac on public.meetings;
create trigger meetings_enforce_manage_rbac
  before update on public.meetings
  for each row execute function public.enforce_meeting_manage_rbac();

-- ---------------------------------------------------------------
-- 6. Enable Supabase Realtime on Posts & Meetings tables
-- ---------------------------------------------------------------
do $$
declare
  v_tbl text;
begin
  foreach v_tbl in array array['posts', 'post_reactions', 'post_comments', 'meetings', 'meeting_invitees']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', v_tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;
