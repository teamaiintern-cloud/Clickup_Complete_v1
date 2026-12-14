-- 0046_rbac_invites_notifications_collab.sql
-- Multi-user 3-tier RBAC (Owner > Admin > Employee), cross-workspace invitations
-- with in-app Realtime notifications, and collaboration extensions for Teams,
-- Meetings (RSVP + agenda + notes + linked Space/List), and SyncUp.
--
-- Security guarantees:
--   - Zero USING (true) / WITH CHECK (true) policies.
--   - All SECURITY DEFINER functions set search_path = '' and check auth.uid().
--   - Existing migrations 0001-0045 remain immutable.

-- ---------------------------------------------------------------
-- 1. Backfill existing workspace creators without an OWNER to OWNER
-- ---------------------------------------------------------------
update public.workspace_members wm
set role = 'OWNER'
from public.workspaces w
where w.id = wm.workspace_id
  and wm.user_id = w.created_by
  and wm.role = 'ADMIN'
  and not exists (
    select 1
    from public.workspace_members existing_owner
    where existing_owner.workspace_id = wm.workspace_id
      and existing_owner.role = 'OWNER'
  );

-- ---------------------------------------------------------------
-- 2. Owner role helper + strict 3-tier workspace_members hierarchy guard
-- ---------------------------------------------------------------
create or replace function public.is_workspace_owner(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_workspace_role(p_workspace_id) = 'OWNER', false);
$$;

revoke all on function public.is_workspace_owner(uuid) from public, anon, authenticated;
grant execute on function public.is_workspace_owner(uuid) to authenticated;

create or replace function public.enforce_workspace_member_rbac()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_workspace_id uuid;
begin
  -- Direct postgres/service maintenance or vetted SECURITY DEFINER RPCs
  if v_actor_id is null or pg_catalog.current_setting('app.bypass_member_rbac', true) = 'on' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    v_workspace_id := old.workspace_id;
  else
    v_workspace_id := new.workspace_id;
  end if;

  select wm.role
  into v_actor_role
  from public.workspace_members wm
  where wm.workspace_id = v_workspace_id
    and wm.user_id = v_actor_id;

  if v_actor_role is null then
    raise exception 'Permission denied: not a workspace member';
  end if;

  if tg_op = 'INSERT' then
    if new.role = 'OWNER' then
      raise exception 'Permission denied: cannot directly assign OWNER role';
    end if;
    if v_actor_role = 'OWNER' then
      return new;
    elsif v_actor_role = 'ADMIN' then
      if new.role in ('MEMBER', 'GUEST') then
        return new;
      end if;
      raise exception 'Permission denied: Admins can only add Employees or Guests';
    else
      raise exception 'Permission denied: Employees cannot add workspace members';
    end if;
  elsif tg_op = 'UPDATE' then
    if old.role = 'OWNER' or new.role = 'OWNER' then
      raise exception 'Permission denied: Owner role cannot be modified directly';
    end if;
    if v_actor_role = 'OWNER' then
      return new;
    elsif v_actor_role = 'ADMIN' then
      if old.role in ('MEMBER', 'GUEST') and new.role in ('MEMBER', 'GUEST') then
        return new;
      end if;
      raise exception 'Permission denied: Admins cannot modify Owners or other Admins';
    else
      raise exception 'Permission denied: Employees cannot modify workspace member roles';
    end if;
  elsif tg_op = 'DELETE' then
    if old.user_id = v_actor_id then
      return old;
    end if;
    if old.role = 'OWNER' then
      raise exception 'Permission denied: cannot remove a Workspace Owner';
    end if;
    if v_actor_role = 'OWNER' then
      return old;
    elsif v_actor_role = 'ADMIN' then
      if old.role in ('MEMBER', 'GUEST') then
        return old;
      end if;
      raise exception 'Permission denied: Admins can only remove Employees or Guests';
    else
      raise exception 'Permission denied: Employees cannot remove workspace members';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

revoke all on function public.enforce_workspace_member_rbac() from public, anon, authenticated;
grant execute on function public.enforce_workspace_member_rbac() to postgres;

drop trigger if exists workspace_members_enforce_rbac on public.workspace_members;
create trigger workspace_members_enforce_rbac
  before insert or update or delete on public.workspace_members
  for each row execute function public.enforce_workspace_member_rbac();

-- ---------------------------------------------------------------
-- 3. Upgrade public.invitations + create public.user_notifications
-- ---------------------------------------------------------------
alter table public.invitations
  add column if not exists scope_type text not null default 'workspace',
  add column if not exists scope_id uuid,
  add column if not exists invitee_user_id uuid references auth.users(id) on delete set null;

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
      and t.relname = 'invitations'
      and c.contype = 'c'
      and (pg_get_constraintdef(c.oid) ilike '%status%' or pg_get_constraintdef(c.oid) ilike '%scope_type%')
  loop
    execute format('alter table public.invitations drop constraint if exists %I', v_conname);
  end loop;
end $$;

alter table public.invitations
  add constraint invitations_status_check
    check (status in ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED')),
  add constraint invitations_scope_type_check
    check (scope_type in ('workspace', 'space', 'folder', 'list'));

create index if not exists invitations_invitee_user_status_idx
  on public.invitations (invitee_user_id, status);

-- Cross-workspace user notifications (invitations, task assignments, meetings, role updates)
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  invitation_id uuid references public.invitations(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  href text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  constraint user_notifications_kind_check check (
    kind in (
      'workspace_invite',
      'invite_accepted',
      'invite_declined',
      'task_assigned',
      'meeting_invite',
      'role_changed',
      'member_removed',
      'chat_mention',
      'team_added'
    )
  ),
  constraint user_notifications_title_length check (char_length(btrim(title)) between 1 and 240),
  constraint user_notifications_body_length check (char_length(body) <= 2000),
  constraint user_notifications_href_length check (char_length(href) <= 500)
);

create index if not exists user_notifications_recipient_created_idx
  on public.user_notifications (recipient_id, is_read, created_at desc);

create index if not exists user_notifications_invitation_idx
  on public.user_notifications (invitation_id)
  where invitation_id is not null;

alter table public.user_notifications enable row level security;
revoke all on table public.user_notifications from anon, authenticated;
grant select, update, delete on table public.user_notifications to authenticated;

drop policy if exists user_notifications_select_own on public.user_notifications;
create policy user_notifications_select_own on public.user_notifications
  for select to authenticated
  using (recipient_id = auth.uid());

drop policy if exists user_notifications_update_own on public.user_notifications;
create policy user_notifications_update_own on public.user_notifications
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

drop policy if exists user_notifications_delete_own on public.user_notifications;
create policy user_notifications_delete_own on public.user_notifications
  for delete to authenticated
  using (recipient_id = auth.uid());

-- Allow invitees to view their own pending invitations in addition to workspace admins
drop policy if exists invitations_select_admin on public.invitations;
create policy invitations_select_admin on public.invitations
  for select to authenticated
  using (
    public.is_workspace_admin(workspace_id)
    or invitee_user_id = auth.uid()
    or lower(btrim(email)) = lower(btrim(coalesce(auth.jwt() ->> 'email', '')))
  );

-- ---------------------------------------------------------------
-- 4. Update bootstrap_current_user() and create_workspace() -> OWNER role
--    + link pending invites by normalized email WITHOUT silently auto-accepting
-- ---------------------------------------------------------------
create or replace function public.create_workspace(p_name text, p_description text)
returns public.workspaces
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_name text := pg_catalog.btrim(p_name);
  v_description text := nullif(pg_catalog.btrim(coalesce(p_description, '')), '');
  v_workspace public.workspaces;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if v_name is null or v_name = '' then
    raise exception 'Workspace name is required';
  end if;
  if pg_catalog.char_length(v_name) > 200 then
    raise exception 'Workspace name is too long';
  end if;
  if v_description is not null and pg_catalog.char_length(v_description) > 2000 then
    raise exception 'Workspace description is too long';
  end if;

  perform pg_catalog.set_config('app.bypass_member_rbac', 'on', true);

  insert into public.workspaces (id, name, description, created_by, created_at, updated_at)
  values (
    pg_catalog.gen_random_uuid(), v_name, v_description, v_user_id,
    pg_catalog.now(), pg_catalog.now()
  )
  returning * into v_workspace;

  insert into public.workspace_members (workspace_id, user_id, role, joined_at)
  values (v_workspace.id, v_user_id, 'OWNER', pg_catalog.now())
  on conflict (workspace_id, user_id) do nothing;

  return v_workspace;
end;
$$;

create or replace function public.bootstrap_current_user()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_full_name text;
  v_avatar_url text;
  v_profile public.profiles;
  v_active_workspace_id uuid;
  v_active_workspace public.workspaces;
  v_workspace public.workspaces;
  v_space public.spaces;
  v_list public.lists;
  v_can_write boolean;
  v_pending record;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  perform pg_advisory_xact_lock(pg_catalog.hashtext(v_user_id::text), 1789);
  perform pg_catalog.set_config('app.bypass_member_rbac', 'on', true);

  select pg_catalog.lower(pg_catalog.btrim(u.email)),
         coalesce(
           nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
           nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), '')
         ),
         coalesce(
           nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'avatar_url'), ''),
           nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'picture'), '')
         )
  into v_email, v_full_name, v_avatar_url
  from auth.users u
  where u.id = v_user_id;

  if not found then
    raise exception 'Auth user not found';
  end if;

  v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(v_email, auth.jwt() ->> 'email', '')));
  if v_email = '' then
    v_email := pg_catalog.lower(
      pg_catalog.regexp_replace(v_user_id::text, '[^a-z0-9]', '', 'g')
    ) || '@example.invalid';
  end if;

  v_full_name := coalesce(
    v_full_name,
    nullif(pg_catalog.split_part(v_email, '@', 1), ''),
    'User'
  );

  insert into public.profiles as p (id, email, full_name, avatar_url, created_at, updated_at)
  values (v_user_id, v_email, v_full_name, v_avatar_url, pg_catalog.now(), pg_catalog.now())
  on conflict (id) do update
  set email = excluded.email,
      full_name = coalesce(nullif(pg_catalog.btrim(p.full_name), ''), excluded.full_name),
      avatar_url = coalesce(p.avatar_url, excluded.avatar_url),
      updated_at = pg_catalog.now();

  -- Link any pending email invitations to this newly registered user and surface in-app notification
  -- (Users explicitly Accept or Decline invitations rather than silent auto-join).
  for v_pending in
    select i.id, i.workspace_id, i.invited_by, i.role, i.scope_type, i.scope_id,
           w.name as workspace_name,
           coalesce(inviter.full_name, 'A teammate') as inviter_name
    from public.invitations i
    join public.workspaces w on w.id = i.workspace_id
    left join public.profiles inviter on inviter.id = i.invited_by
    where i.status = 'PENDING'
      and pg_catalog.lower(pg_catalog.btrim(i.email)) = v_email
      and i.expires_at > pg_catalog.now()
  loop
    update public.invitations
    set invitee_user_id = v_user_id, updated_at = pg_catalog.now()
    where id = v_pending.id and invitee_user_id is null;

    if not exists (
      select 1
      from public.user_notifications n
      where n.recipient_id = v_user_id
        and n.invitation_id = v_pending.id
        and n.kind = 'workspace_invite'
    ) then
      insert into public.user_notifications (
        recipient_id, actor_id, workspace_id, invitation_id, kind, title, body, href, metadata
      ) values (
        v_user_id,
        v_pending.invited_by,
        v_pending.workspace_id,
        v_pending.id,
        'workspace_invite',
        v_pending.inviter_name || ' invited you to ' || v_pending.workspace_name,
        'Role: ' || case when v_pending.role = 'ADMIN' then 'Admin' when v_pending.role = 'GUEST' then 'Guest' else 'Employee' end,
        '',
        pg_catalog.jsonb_build_object(
          'workspace_id', v_pending.workspace_id,
          'workspace_name', v_pending.workspace_name,
          'inviter_name', v_pending.inviter_name,
          'role', v_pending.role,
          'scope_type', v_pending.scope_type,
          'scope_id', v_pending.scope_id
        )
      );
    end if;
  end loop;

  -- Recover orphaned workspaces created by this user that have zero members.
  insert into public.workspace_members (workspace_id, user_id, role, joined_at)
  select w.id, v_user_id, 'OWNER', pg_catalog.now()
  from public.workspaces w
  where w.created_by = v_user_id
    and not exists (
      select 1 from public.workspace_members wm where wm.workspace_id = w.id
    )
  on conflict (workspace_id, user_id) do nothing;

  -- Every signed-up user owns their personal default workspace as OWNER.
  if not exists (
    select 1 from public.workspace_members wm where wm.user_id = v_user_id
  ) then
    insert into public.workspaces (id, name, description, created_by, created_at, updated_at)
    values (
      pg_catalog.gen_random_uuid(),
      v_full_name || '''s workspace',
      'This is your default workspace',
      v_user_id,
      pg_catalog.now(),
      pg_catalog.now()
    )
    returning * into v_workspace;

    insert into public.workspace_members (workspace_id, user_id, role, joined_at)
    values (v_workspace.id, v_user_id, 'OWNER', pg_catalog.now())
    on conflict (workspace_id, user_id) do nothing;
  end if;

  select p.active_workspace_id into v_active_workspace_id
  from public.profiles p
  where p.id = v_user_id;

  if v_active_workspace_id is null or not exists (
    select 1
    from public.workspace_members wm
    where wm.user_id = v_user_id and wm.workspace_id = v_active_workspace_id
  ) then
    select wm.workspace_id into v_active_workspace_id
    from public.workspace_members wm
    where wm.user_id = v_user_id
    order by (case when wm.role = 'OWNER' then 0 else 1 end), wm.joined_at asc, wm.workspace_id asc
    limit 1;

    if v_active_workspace_id is not null then
      update public.profiles p
      set active_workspace_id = v_active_workspace_id, updated_at = pg_catalog.now()
      where p.id = v_user_id;
    end if;
  end if;

  select * into v_profile from public.profiles p where p.id = v_user_id;
  select * into v_active_workspace from public.workspaces w where w.id = v_active_workspace_id;
  if v_workspace.id is null then
    v_workspace := v_active_workspace;
  end if;

  if v_active_workspace_id is not null then
    select exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = v_active_workspace_id
        and wm.user_id = v_user_id
        and wm.role in ('OWNER', 'ADMIN', 'MEMBER')
    ) into v_can_write;

    select * into v_space
    from public.spaces s
    where s.workspace_id = v_active_workspace_id
    order by s.created_at asc, s.id asc
    limit 1;

    if v_space.id is null and v_can_write then
      insert into public.spaces (
        id, workspace_id, name, description, is_private, icon_active_color, icon_name, created_at, updated_at
      )
      values (
        pg_catalog.gen_random_uuid(), v_active_workspace_id, 'Space', '', false, 'indigo-500', '',
        pg_catalog.now(), pg_catalog.now()
      )
      returning * into v_space;
    end if;

    if v_space.id is not null then
      select * into v_list
      from public.lists l
      where l.space_id = v_space.id
      order by l.created_at asc, l.id asc
      limit 1;

      if v_list.id is null and v_can_write then
        insert into public.lists (id, space_id, name, is_private, created_at, updated_at)
        values (
          pg_catalog.gen_random_uuid(), v_space.id, 'List', false,
          pg_catalog.now(), pg_catalog.now()
        )
        returning * into v_list;
      end if;
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'profile', coalesce(pg_catalog.to_jsonb(v_profile), '{}'::jsonb),
    'memberships', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(wm) order by wm.joined_at, wm.workspace_id)
      from public.workspace_members wm
      where wm.user_id = v_user_id
    ), '[]'::jsonb),
    'active_workspace', coalesce(pg_catalog.to_jsonb(v_active_workspace), '{}'::jsonb),
    'workspace', coalesce(pg_catalog.to_jsonb(v_workspace), '{}'::jsonb),
    'space', coalesce(pg_catalog.to_jsonb(v_space), '{}'::jsonb),
    'list', coalesce(pg_catalog.to_jsonb(v_list), '{}'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------
-- 5. Secure Invitation, Notification & Member Management RPCs
-- ---------------------------------------------------------------
create or replace function public.invite_workspace_member(
  p_workspace_id uuid,
  p_email text,
  p_role text default 'MEMBER',
  p_scope_type text default 'workspace',
  p_scope_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
  v_role text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_role, 'MEMBER')));
  v_scope_type text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_scope_type, 'workspace')));
  v_invitee_id uuid;
  v_workspace_name text;
  v_inviter_name text;
  v_scope_name text;
  v_invitation public.invitations;
  v_token text;
begin
  if v_actor_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_workspace_id is null then
    raise exception 'Workspace is required';
  end if;
  if v_email = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'A valid email address is required';
  end if;
  if v_role = 'EMPLOYEE' then
    v_role := 'MEMBER';
  end if;
  if v_role not in ('ADMIN', 'MEMBER', 'GUEST') then
    raise exception 'Invalid invitation role';
  end if;
  if v_scope_type not in ('workspace', 'space', 'folder', 'list') then
    raise exception 'Invalid invitation scope';
  end if;

  select wm.role
  into v_actor_role
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id
    and wm.user_id = v_actor_id;

  if v_actor_role is null then
    raise exception 'Permission denied: not a workspace member';
  end if;
  if v_actor_role = 'OWNER' then
    -- Owner can invite ADMIN, MEMBER (Employee), or GUEST
    null;
  elsif v_actor_role = 'ADMIN' then
    if v_role = 'ADMIN' then
      raise exception 'Permission denied: only the Workspace Owner can invite Admins';
    end if;
  else
    raise exception 'Permission denied: Employees cannot invite workspace members';
  end if;

  select w.name into v_workspace_name from public.workspaces w where w.id = p_workspace_id;
  if v_workspace_name is null then
    raise exception 'Workspace not found';
  end if;

  select coalesce(nullif(pg_catalog.btrim(p.full_name), ''), 'A teammate')
  into v_inviter_name
  from public.profiles p
  where p.id = v_actor_id;

  -- Validate optional container scope belongs to this workspace
  if v_scope_type = 'space' and p_scope_id is not null then
    select s.name into v_scope_name
    from public.spaces s
    where s.id = p_scope_id and s.workspace_id = p_workspace_id;
    if v_scope_name is null then
      raise exception 'Space not found in this workspace';
    end if;
  elsif v_scope_type = 'folder' and p_scope_id is not null then
    select f.name into v_scope_name
    from public.folders f
    join public.spaces s on s.id = f.space_id
    where f.id = p_scope_id and s.workspace_id = p_workspace_id;
    if v_scope_name is null then
      raise exception 'Folder not found in this workspace';
    end if;
  elsif v_scope_type = 'list' and p_scope_id is not null then
    select l.name into v_scope_name
    from public.lists l
    join public.spaces s on s.id = l.space_id
    where l.id = p_scope_id and s.workspace_id = p_workspace_id;
    if v_scope_name is null then
      raise exception 'List not found in this workspace';
    end if;
  else
    v_scope_type := 'workspace';
    p_scope_id := null;
  end if;

  -- Resolve existing auth user if already registered
  select u.id
  into v_invitee_id
  from auth.users u
  where pg_catalog.lower(pg_catalog.btrim(u.email)) = v_email
  limit 1;

  if v_invitee_id is not null and exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id and wm.user_id = v_invitee_id
  ) then
    raise exception 'This user is already a member of the workspace';
  end if;

  v_token := pg_catalog.replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '');

  -- Update existing PENDING invitation for same workspace+email or insert fresh one
  select i.* into v_invitation
  from public.invitations i
  where i.workspace_id = p_workspace_id
    and pg_catalog.lower(pg_catalog.btrim(i.email)) = v_email
    and i.status = 'PENDING'
  limit 1;

  if found then
    update public.invitations
    set role = v_role,
        scope_type = v_scope_type,
        scope_id = p_scope_id,
        invitee_user_id = coalesce(v_invitee_id, invitee_user_id),
        invited_by = v_actor_id,
        token = v_token,
        expires_at = pg_catalog.now() + interval '14 days',
        updated_at = pg_catalog.now()
    where id = v_invitation.id
    returning * into v_invitation;
  else
    insert into public.invitations (
      workspace_id, email, role, token, status, invited_by,
      scope_type, scope_id, invitee_user_id, expires_at
    ) values (
      p_workspace_id, v_email, v_role, v_token, 'PENDING', v_actor_id,
      v_scope_type, p_scope_id, v_invitee_id, pg_catalog.now() + interval '14 days'
    )
    returning * into v_invitation;
  end if;

  -- Immediately deliver real-time in-app notification if user is already registered
  if v_invitee_id is not null then
    delete from public.user_notifications
    where recipient_id = v_invitee_id
      and invitation_id = v_invitation.id
      and kind = 'workspace_invite';

    insert into public.user_notifications (
      recipient_id, actor_id, workspace_id, invitation_id, kind, title, body, href, metadata
    ) values (
      v_invitee_id,
      v_actor_id,
      p_workspace_id,
      v_invitation.id,
      'workspace_invite',
      v_inviter_name || ' invited you to ' || v_workspace_name,
      case
        when v_scope_name is not null then
          'Role: ' || (case when v_role = 'ADMIN' then 'Admin' when v_role = 'GUEST' then 'Guest' else 'Employee' end) || ' • Access to ' || v_scope_name
        else
          'Role: ' || (case when v_role = 'ADMIN' then 'Admin' when v_role = 'GUEST' then 'Guest' else 'Employee' end)
      end,
      '',
      pg_catalog.jsonb_build_object(
        'workspace_id', p_workspace_id,
        'workspace_name', v_workspace_name,
        'inviter_name', v_inviter_name,
        'role', v_role,
        'scope_type', v_scope_type,
        'scope_id', p_scope_id,
        'scope_name', coalesce(v_scope_name, '')
      )
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_invitation.id,
    'workspace_id', v_invitation.workspace_id,
    'workspace_name', v_workspace_name,
    'email', v_invitation.email,
    'role', v_invitation.role,
    'scope_type', v_invitation.scope_type,
    'scope_id', v_invitation.scope_id,
    'scope_name', coalesce(v_scope_name, ''),
    'status', v_invitation.status,
    'token', v_invitation.token,
    'invitee_registered', v_invitee_id is not null,
    'created_at', v_invitation.created_at
  );
end;
$$;

create or replace function public.list_my_pending_invitations()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select pg_catalog.lower(pg_catalog.btrim(u.email))
  into v_email
  from auth.users u
  where u.id = v_user_id;

  v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(v_email, auth.jwt() ->> 'email', '')));

  return coalesce((
    select pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', i.id,
        'workspace_id', i.workspace_id,
        'workspace_name', w.name,
        'email', i.email,
        'role', i.role,
        'scope_type', i.scope_type,
        'scope_id', i.scope_id,
        'scope_name', coalesce(
          case
            when i.scope_type = 'space' then (select s.name from public.spaces s where s.id = i.scope_id)
            when i.scope_type = 'folder' then (select f.name from public.folders f where f.id = i.scope_id)
            when i.scope_type = 'list' then (select l.name from public.lists l where l.id = i.scope_id)
            else ''
          end,
          ''
        ),
        'inviter_id', i.invited_by,
        'inviter_name', coalesce(nullif(pg_catalog.btrim(inv.full_name), ''), 'Workspace Admin'),
        'inviter_email', coalesce(inv.email, ''),
        'status', i.status,
        'created_at', i.created_at,
        'expires_at', i.expires_at
      )
      order by i.created_at desc
    )
    from public.invitations i
    join public.workspaces w on w.id = i.workspace_id
    left join public.profiles inv on inv.id = i.invited_by
    where i.status = 'PENDING'
      and i.expires_at > pg_catalog.now()
      and (
        i.invitee_user_id = v_user_id
        or pg_catalog.lower(pg_catalog.btrim(i.email)) = v_email
      )
  ), '[]'::jsonb);
end;
$$;

create or replace function public.respond_workspace_invitation(
  p_invitation_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_user_name text;
  v_action text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_action, '')));
  v_inv public.invitations;
  v_workspace_name text;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_invitation_id is null or v_action not in ('accept', 'decline') then
    raise exception 'Valid invitation id and action (accept/decline) are required';
  end if;

  select pg_catalog.lower(pg_catalog.btrim(u.email))
  into v_email
  from auth.users u
  where u.id = v_user_id;

  v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(v_email, auth.jwt() ->> 'email', '')));

  select coalesce(nullif(pg_catalog.btrim(p.full_name), ''), 'A member')
  into v_user_name
  from public.profiles p
  where p.id = v_user_id;

  select i.* into v_inv
  from public.invitations i
  where i.id = p_invitation_id
    and i.status = 'PENDING'
    and i.expires_at > pg_catalog.now()
    and (
      i.invitee_user_id = v_user_id
      or pg_catalog.lower(pg_catalog.btrim(i.email)) = v_email
    )
  for update;

  if not found then
    raise exception 'Invitation not found, expired, or already handled';
  end if;

  select w.name into v_workspace_name from public.workspaces w where w.id = v_inv.workspace_id;

  if v_action = 'accept' then
    perform pg_catalog.set_config('app.bypass_member_rbac', 'on', true);

    insert into public.workspace_members (workspace_id, user_id, role, joined_at)
    values (v_inv.workspace_id, v_user_id, v_inv.role, pg_catalog.now())
    on conflict (workspace_id, user_id) do update
      set role = case
        when public.workspace_members.role = 'OWNER' then 'OWNER'
        else excluded.role
      end;

    -- Grant optional container-level access when scoped to a Space, Folder, or List
    if v_inv.scope_id is not null and v_inv.scope_type in ('space', 'folder', 'list') then
      insert into public.container_access (
        workspace_id, user_id, space_id, folder_id, list_id, permission
      ) values (
        v_inv.workspace_id,
        v_user_id,
        case when v_inv.scope_type = 'space' then v_inv.scope_id else null end,
        case when v_inv.scope_type = 'folder' then v_inv.scope_id else null end,
        case when v_inv.scope_type = 'list' then v_inv.scope_id else null end,
        'edit'
      )
      on conflict do nothing;
    end if;

    update public.invitations
    set status = 'ACCEPTED',
        invitee_user_id = v_user_id,
        updated_at = pg_catalog.now()
    where id = v_inv.id;

    update public.user_notifications
    set is_read = true
    where recipient_id = v_user_id and invitation_id = v_inv.id;

    if v_inv.invited_by is not null and v_inv.invited_by <> v_user_id then
      insert into public.user_notifications (
        recipient_id, actor_id, workspace_id, invitation_id, kind, title, body, href, metadata
      ) values (
        v_inv.invited_by,
        v_user_id,
        v_inv.workspace_id,
        v_inv.id,
        'invite_accepted',
        v_user_name || ' accepted your invitation',
        'Joined ' || coalesce(v_workspace_name, 'Workspace') || ' as ' ||
          case when v_inv.role = 'ADMIN' then 'Admin' when v_inv.role = 'GUEST' then 'Guest' else 'Employee' end,
        '/' || v_inv.workspace_id::text || '/people',
        pg_catalog.jsonb_build_object('workspace_id', v_inv.workspace_id, 'role', v_inv.role)
      );
    end if;

    return pg_catalog.jsonb_build_object(
      'status', 'ACCEPTED',
      'workspace_id', v_inv.workspace_id,
      'workspace_name', coalesce(v_workspace_name, 'Workspace'),
      'role', v_inv.role
    );
  else
    update public.invitations
    set status = 'DECLINED',
        invitee_user_id = v_user_id,
        updated_at = pg_catalog.now()
    where id = v_inv.id;

    update public.user_notifications
    set is_read = true
    where recipient_id = v_user_id and invitation_id = v_inv.id;

    if v_inv.invited_by is not null and v_inv.invited_by <> v_user_id then
      insert into public.user_notifications (
        recipient_id, actor_id, workspace_id, invitation_id, kind, title, body, href, metadata
      ) values (
        v_inv.invited_by,
        v_user_id,
        v_inv.workspace_id,
        v_inv.id,
        'invite_declined',
        v_user_name || ' declined your invitation',
        'Declined access to ' || coalesce(v_workspace_name, 'Workspace'),
        '/' || v_inv.workspace_id::text || '/people',
        pg_catalog.jsonb_build_object('workspace_id', v_inv.workspace_id)
      );
    end if;

    return pg_catalog.jsonb_build_object(
      'status', 'DECLINED',
      'workspace_id', v_inv.workspace_id
    );
  end if;
end;
$$;

create or replace function public.revoke_workspace_invitation(p_invitation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_inv public.invitations;
begin
  if v_actor_id is null then
    raise exception 'Not authenticated';
  end if;

  select i.* into v_inv
  from public.invitations i
  where i.id = p_invitation_id and i.status = 'PENDING'
  for update;

  if not found then
    raise exception 'Pending invitation not found';
  end if;

  select wm.role into v_actor_role
  from public.workspace_members wm
  where wm.workspace_id = v_inv.workspace_id and wm.user_id = v_actor_id;

  if v_actor_role = 'OWNER' then
    null;
  elsif v_actor_role = 'ADMIN' and v_inv.role in ('MEMBER', 'GUEST') then
    null;
  else
    raise exception 'Permission denied: cannot revoke this invitation';
  end if;

  update public.invitations
  set status = 'CANCELLED', updated_at = pg_catalog.now()
  where id = v_inv.id;

  delete from public.user_notifications
  where invitation_id = v_inv.id and kind = 'workspace_invite';

  return true;
end;
$$;

create or replace function public.resend_workspace_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_inv public.invitations;
  v_workspace_name text;
  v_inviter_name text;
begin
  if v_actor_id is null then
    raise exception 'Not authenticated';
  end if;

  select i.* into v_inv
  from public.invitations i
  where i.id = p_invitation_id and i.status = 'PENDING'
  for update;

  if not found then
    raise exception 'Pending invitation not found';
  end if;

  select wm.role into v_actor_role
  from public.workspace_members wm
  where wm.workspace_id = v_inv.workspace_id and wm.user_id = v_actor_id;

  if v_actor_role = 'OWNER' then
    null;
  elsif v_actor_role = 'ADMIN' and v_inv.role in ('MEMBER', 'GUEST') then
    null;
  else
    raise exception 'Permission denied: cannot resend this invitation';
  end if;

  update public.invitations
  set expires_at = pg_catalog.now() + interval '14 days',
      updated_at = pg_catalog.now()
  where id = v_inv.id
  returning * into v_inv;

  select w.name into v_workspace_name from public.workspaces w where w.id = v_inv.workspace_id;
  select coalesce(nullif(pg_catalog.btrim(p.full_name), ''), 'A teammate')
  into v_inviter_name
  from public.profiles p where p.id = v_actor_id;

  if v_inv.invitee_user_id is not null then
    insert into public.user_notifications (
      recipient_id, actor_id, workspace_id, invitation_id, kind, title, body, href, metadata
    ) values (
      v_inv.invitee_user_id,
      v_actor_id,
      v_inv.workspace_id,
      v_inv.id,
      'workspace_invite',
      v_inviter_name || ' reminded you to join ' || coalesce(v_workspace_name, 'Workspace'),
      'Role: ' || case when v_inv.role = 'ADMIN' then 'Admin' when v_inv.role = 'GUEST' then 'Guest' else 'Employee' end,
      '',
      pg_catalog.jsonb_build_object(
        'workspace_id', v_inv.workspace_id,
        'workspace_name', coalesce(v_workspace_name, 'Workspace'),
        'inviter_name', v_inviter_name,
        'role', v_inv.role
      )
    );
  end if;

  return pg_catalog.jsonb_build_object('id', v_inv.id, 'expires_at', v_inv.expires_at);
end;
$$;

create or replace function public.manage_workspace_member_role(
  p_workspace_id uuid,
  p_target_user_id uuid,
  p_new_role text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_new_role text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_new_role, '')));
  v_workspace_name text;
begin
  if v_actor_id is null then
    raise exception 'Not authenticated';
  end if;
  if v_new_role = 'EMPLOYEE' then
    v_new_role := 'MEMBER';
  end if;
  if v_new_role not in ('ADMIN', 'MEMBER', 'GUEST') then
    raise exception 'Invalid target role';
  end if;

  select wm.role into v_actor_role
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id and wm.user_id = v_actor_id;

  select wm.role into v_target_role
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id and wm.user_id = p_target_user_id;

  if v_actor_role is null or v_target_role is null then
    raise exception 'Membership not found';
  end if;
  if v_target_role = 'OWNER' then
    raise exception 'Permission denied: Workspace Owner role cannot be changed';
  end if;
  if v_actor_role = 'OWNER' then
    null;
  elsif v_actor_role = 'ADMIN' then
    if v_target_role not in ('MEMBER', 'GUEST') or v_new_role not in ('MEMBER', 'GUEST') then
      raise exception 'Permission denied: Admins cannot promote to Admin or modify Admins';
    end if;
  else
    raise exception 'Permission denied: Employees cannot change member roles';
  end if;

  perform pg_catalog.set_config('app.bypass_member_rbac', 'on', true);

  update public.workspace_members
  set role = v_new_role
  where workspace_id = p_workspace_id and user_id = p_target_user_id;

  select w.name into v_workspace_name from public.workspaces w where w.id = p_workspace_id;

  if p_target_user_id <> v_actor_id then
    insert into public.user_notifications (
      recipient_id, actor_id, workspace_id, kind, title, body, href, metadata
    ) values (
      p_target_user_id,
      v_actor_id,
      p_workspace_id,
      'role_changed',
      'Your role in ' || coalesce(v_workspace_name, 'Workspace') || ' changed',
      'You are now ' || case when v_new_role = 'ADMIN' then 'Admin' when v_new_role = 'GUEST' then 'Guest' else 'Employee' end,
      '/' || p_workspace_id::text || '/home',
      pg_catalog.jsonb_build_object('workspace_id', p_workspace_id, 'role', v_new_role)
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'workspace_id', p_workspace_id,
    'user_id', p_target_user_id,
    'role', v_new_role
  );
end;
$$;

create or replace function public.remove_workspace_member(
  p_workspace_id uuid,
  p_target_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_workspace_name text;
begin
  if v_actor_id is null then
    raise exception 'Not authenticated';
  end if;

  select wm.role into v_actor_role
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id and wm.user_id = v_actor_id;

  select wm.role into v_target_role
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id and wm.user_id = p_target_user_id;

  if v_actor_role is null or v_target_role is null then
    raise exception 'Membership not found';
  end if;
  if v_target_role = 'OWNER' then
    raise exception 'Permission denied: Workspace Owner cannot be removed';
  end if;
  if v_actor_role = 'OWNER' then
    null;
  elsif v_actor_role = 'ADMIN' then
    if v_target_role not in ('MEMBER', 'GUEST') then
      raise exception 'Permission denied: Admins can only remove Employees or Guests';
    end if;
  else
    raise exception 'Permission denied: Employees cannot remove workspace members';
  end if;

  select w.name into v_workspace_name from public.workspaces w where w.id = p_workspace_id;

  perform pg_catalog.set_config('app.bypass_member_rbac', 'on', true);

  delete from public.workspace_members
  where workspace_id = p_workspace_id and user_id = p_target_user_id;

  if p_target_user_id <> v_actor_id then
    insert into public.user_notifications (
      recipient_id, actor_id, workspace_id, kind, title, body, href, metadata
    ) values (
      p_target_user_id,
      v_actor_id,
      null,
      'member_removed',
      'Removed from ' || coalesce(v_workspace_name, 'Workspace'),
      'Your membership in ' || coalesce(v_workspace_name, 'Workspace') || ' has been revoked.',
      '',
      pg_catalog.jsonb_build_object('workspace_id', p_workspace_id)
    );
  end if;

  return true;
end;
$$;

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
  if p_kind not in ('task_assigned', 'meeting_invite', 'chat_mention', 'team_added') then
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

revoke all on function public.invite_workspace_member(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.list_my_pending_invitations() from public, anon, authenticated;
revoke all on function public.respond_workspace_invitation(uuid, text) from public, anon, authenticated;
revoke all on function public.revoke_workspace_invitation(uuid) from public, anon, authenticated;
revoke all on function public.resend_workspace_invitation(uuid) from public, anon, authenticated;
revoke all on function public.manage_workspace_member_role(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.remove_workspace_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.notify_workspace_member(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;

grant execute on function public.invite_workspace_member(uuid, text, text, text, uuid) to authenticated;
grant execute on function public.list_my_pending_invitations() to authenticated;
grant execute on function public.respond_workspace_invitation(uuid, text) to authenticated;
grant execute on function public.revoke_workspace_invitation(uuid) to authenticated;
grant execute on function public.resend_workspace_invitation(uuid) to authenticated;
grant execute on function public.manage_workspace_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.remove_workspace_member(uuid, uuid) to authenticated;
grant execute on function public.notify_workspace_member(uuid, uuid, text, text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------
-- 6. Tighten 3-Tier RBAC RLS Policies Across Modules (Zero USING(true))
-- ---------------------------------------------------------------

-- Workspaces: DELETE restricted strictly to Workspace Owner
drop policy if exists workspaces_delete_admin on public.workspaces;
create policy workspaces_delete_admin on public.workspaces
  for delete to authenticated
  using (public.is_workspace_owner(id));

-- Automations: Owner & Admin only for write (Employee can read active rules & run logs)
drop policy if exists automations_insert on public.automations;
create policy automations_insert on public.automations
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.is_workspace_admin(workspace_id)
  );

drop policy if exists automations_update on public.automations;
create policy automations_update on public.automations
  for update to authenticated
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

drop policy if exists automations_delete on public.automations;
create policy automations_delete on public.automations
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

-- Teams & Team Members: Owner & Admin only for create/update/delete; Employees can view
drop policy if exists teams_insert on public.teams;
create policy teams_insert on public.teams
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.is_workspace_admin(workspace_id)
  );

drop policy if exists teams_update on public.teams;
create policy teams_update on public.teams
  for update to authenticated
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

drop policy if exists teams_delete on public.teams;
create policy teams_delete on public.teams
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

drop policy if exists team_members_insert on public.team_members;
create policy team_members_insert on public.team_members
  for insert to authenticated
  with check (
    exists (
      select 1 from public.teams t
      where t.id = team_id
        and public.is_workspace_admin(t.workspace_id)
        and public._user_belongs_to_workspace(t.workspace_id, user_id)
    )
  );

drop policy if exists team_members_delete on public.team_members;
create policy team_members_delete on public.team_members
  for delete to authenticated
  using (
    exists (
      select 1 from public.teams t
      where t.id = team_id
        and public.is_workspace_admin(t.workspace_id)
    )
  );

-- Spaces, Folders, Lists: DELETE restricted to Owner/Admin (personal list owner retains own personal list delete)
drop policy if exists spaces_delete_member on public.spaces;
create policy spaces_delete_member on public.spaces
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

drop policy if exists folders_delete_member on public.folders;
create policy folders_delete_member on public.folders
  for delete to authenticated
  using (
    exists (
      select 1 from public.spaces s
      where s.id = space_id and public.is_workspace_admin(s.workspace_id)
    )
  );

drop policy if exists lists_delete_member on public.lists;
create policy lists_delete_member on public.lists
  for delete to authenticated
  using (
    (is_personal and owner_id = auth.uid())
    or exists (
      select 1 from public.spaces s
      where s.id = space_id and public.is_workspace_admin(s.workspace_id)
    )
  );

-- Block non-admin privacy flips on existing Spaces, Folders, Lists
create or replace function public.guard_container_privacy_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
begin
  if auth.uid() is null or new.is_private = old.is_private then
    return new;
  end if;

  if tg_table_name = 'spaces' then
    v_workspace_id := old.workspace_id;
  else
    select s.workspace_id into v_workspace_id
    from public.spaces s
    where s.id = old.space_id;
  end if;

  if not public.is_workspace_admin(v_workspace_id) then
    raise exception 'Permission denied: only Workspace Owners and Admins can change container privacy';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_container_privacy_update() from public, anon, authenticated;
grant execute on function public.guard_container_privacy_update() to postgres;

drop trigger if exists spaces_guard_privacy_update on public.spaces;
create trigger spaces_guard_privacy_update
  before update of is_private on public.spaces
  for each row execute function public.guard_container_privacy_update();

drop trigger if exists folders_guard_privacy_update on public.folders;
create trigger folders_guard_privacy_update
  before update of is_private on public.folders
  for each row execute function public.guard_container_privacy_update();

drop trigger if exists lists_guard_privacy_update on public.lists;
create trigger lists_guard_privacy_update
  before update of is_private on public.lists
  for each row execute function public.guard_container_privacy_update();

-- Tasks: Permanent DELETE allowed for Owner/Admin or task creator (Employees cannot hard-delete others' tasks)
drop policy if exists tasks_delete_member on public.tasks;
create policy tasks_delete_member on public.tasks
  for delete to authenticated
  using (
    public.can_access_list(list_id)
    and (
      creator_id = auth.uid()
      or exists (
        select 1 from public.lists l
        join public.spaces s on s.id = l.space_id
        where l.id = list_id and public.is_workspace_admin(s.workspace_id)
      )
    )
  );

-- Goals, Dashboards, Templates: DELETE restricted to Owner/Admin (or personal private creator)
drop policy if exists goals_delete on public.goals;
create policy goals_delete on public.goals
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

drop policy if exists dashboards_delete on public.dashboards;
create policy dashboards_delete on public.dashboards
  for delete to authenticated
  using (
    public.is_workspace_admin(workspace_id)
    or (is_private = true and created_by = auth.uid())
  );

drop policy if exists task_templates_delete on public.task_templates;
create policy task_templates_delete on public.task_templates
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

drop policy if exists list_templates_delete on public.list_templates;
create policy list_templates_delete on public.list_templates
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

-- Chat Channels: DELETE restricted to Owner/Admin (or DM creator)
drop policy if exists chat_channels_delete on public.chat_channels;
create policy chat_channels_delete on public.chat_channels
  for delete to authenticated
  using (
    public.is_workspace_admin(workspace_id)
    or (kind = 'dm' and created_by = auth.uid())
  );

-- Meetings: DELETE restricted to Owner/Admin or meeting creator
drop policy if exists meetings_delete on public.meetings;
create policy meetings_delete on public.meetings
  for delete to authenticated
  using (
    public.is_workspace_admin(workspace_id)
    or created_by = auth.uid()
  );

-- ---------------------------------------------------------------
-- 7. Collaboration Schema Extensions (Teams, Tasks Team Link, Meetings & RSVP)
-- ---------------------------------------------------------------
alter table public.teams
  add column if not exists description text not null default '',
  add column if not exists lead_user_id uuid references auth.users(id) on delete set null,
  add column if not exists color text not null default '#7B68EE';

alter table public.tasks
  add column if not exists team_id uuid references public.teams(id) on delete set null;

create index if not exists tasks_team_id_idx on public.tasks (team_id) where team_id is not null;

alter table public.meetings
  add column if not exists duration_minutes integer not null default 30,
  add column if not exists agenda text not null default '',
  add column if not exists notes text not null default '',
  add column if not exists space_id uuid references public.spaces(id) on delete set null,
  add column if not exists list_id uuid references public.lists(id) on delete set null;

create table if not exists public.meeting_invitees (
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rsvp_status text not null default 'pending',
  updated_at timestamptz not null default now(),
  primary key (meeting_id, user_id),
  constraint meeting_invitees_rsvp_check check (rsvp_status in ('pending', 'going', 'maybe', 'declined'))
);

create index if not exists meeting_invitees_user_idx on public.meeting_invitees (user_id, rsvp_status);

alter table public.meeting_invitees enable row level security;
revoke all on table public.meeting_invitees from anon, authenticated;
grant select, insert, update, delete on table public.meeting_invitees to authenticated;

drop policy if exists meeting_invitees_select on public.meeting_invitees;
create policy meeting_invitees_select on public.meeting_invitees
  for select to authenticated
  using (
    exists (
      select 1 from public.meetings m
      where m.id = meeting_id
        and m.workspace_id in (select public.current_workspace_ids())
    )
  );

drop policy if exists meeting_invitees_insert on public.meeting_invitees;
create policy meeting_invitees_insert on public.meeting_invitees
  for insert to authenticated
  with check (
    exists (
      select 1 from public.meetings m
      where m.id = meeting_id
        and public.can_write_workspace(m.workspace_id)
        and public._user_belongs_to_workspace(m.workspace_id, user_id)
    )
  );

drop policy if exists meeting_invitees_update on public.meeting_invitees;
create policy meeting_invitees_update on public.meeting_invitees
  for update to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.meetings m
      where m.id = meeting_id
        and (m.created_by = auth.uid() or public.is_workspace_admin(m.workspace_id))
    )
  )
  with check (
    user_id = auth.uid()
    or exists (
      select 1 from public.meetings m
      where m.id = meeting_id
        and (m.created_by = auth.uid() or public.is_workspace_admin(m.workspace_id))
    )
  );

drop policy if exists meeting_invitees_delete on public.meeting_invitees;
create policy meeting_invitees_delete on public.meeting_invitees
  for delete to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.meetings m
      where m.id = meeting_id
        and (m.created_by = auth.uid() or public.is_workspace_admin(m.workspace_id))
    )
  );

-- ---------------------------------------------------------------
-- 8. Realtime Publication Registration
-- ---------------------------------------------------------------
do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array[
      'user_notifications',
      'invitations',
      'workspace_members',
      'meeting_invitees',
      'teams',
      'team_members',
      'meetings'
    ]
    loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end $$;
