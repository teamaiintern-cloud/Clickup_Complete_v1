-- 0041_full_feature_repairs.sql
-- Consolidated idempotent schema, trigger, RPC, and RLS repairs:
--   1. Expand saved_views_group_check & saved_views_type_check constraints
--   2. Add UPDATE grants & RLS policies for skills and posts (+ posts Realtime)
--   3. Allow channel managers to update/pin chat_messages + secure toggle_chat_message_pin RPC
--   4. Fix Automations loop depth guard, workspace-member check on assign, & assignee_changed trigger
--   5. Enrich read_shared_dashboard (live metrics/tasks) & read_shared_whiteboard (item styles)

-- ---------------------------------------------------------------------------
-- 1. saved_views constraints (assignee/tag/custom/due grouping & box/team views)
-- ---------------------------------------------------------------------------
alter table public.saved_views drop constraint if exists saved_views_group_check;
alter table public.saved_views
  add constraint saved_views_group_check
  check (group_by in ('status', 'priority', 'assignee', 'tag', 'custom', 'due', 'none'));

alter table public.saved_views drop constraint if exists saved_views_type_check;
alter table public.saved_views
  add constraint saved_views_type_check
  check (view_type in (
    'list', 'board', 'calendar', 'table', 'gantt',
    'timeline', 'workload', 'map', 'activity', 'everything', 'embed',
    'box', 'team'
  ));

-- ---------------------------------------------------------------------------
-- 2. Skills & Posts UPDATE RLS + Grants (+ Realtime on posts & whiteboard_comments)
-- ---------------------------------------------------------------------------
drop policy if exists skills_update on public.skills;
create policy skills_update on public.skills
  for update to authenticated
  using (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  )
  with check (
    user_id = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
  );

grant update (title, prompt) on table public.skills to authenticated;

drop policy if exists posts_update on public.posts;
create policy posts_update on public.posts
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
    and (author_id = auth.uid() or public.is_workspace_admin(workspace_id))
  );

grant update (body) on table public.posts to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'posts'
  ) then
    alter publication supabase_realtime add table public.posts;
  end if;
exception when duplicate_object then null;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'whiteboard_comments'
  ) then
    alter publication supabase_realtime add table public.whiteboard_comments;
  end if;
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Chat message pinning RLS & secure member pin RPC
-- ---------------------------------------------------------------------------
drop policy if exists chat_messages_update on public.chat_messages;
create policy chat_messages_update on public.chat_messages
  for update to authenticated
  using (
    public.chat_can_post(channel_id)
    and (author_id = auth.uid() or public.chat_can_manage(channel_id))
  )
  with check (
    public.chat_can_post(channel_id)
    and (author_id = auth.uid() or public.chat_can_manage(channel_id))
  );

create or replace function public.toggle_chat_message_pin(
  p_message_id uuid,
  p_pinned boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select m.channel_id into v_channel_id
  from public.chat_messages m
  where m.id = p_message_id and m.deleted_at is null
  limit 1;

  if v_channel_id is null then
    raise exception 'Message not found';
  end if;

  if not public.chat_can_post(v_channel_id) then
    raise exception 'Permission denied to pin messages in this channel';
  end if;

  update public.chat_messages
  set is_pinned = coalesce(p_pinned, false)
  where id = p_message_id;

  return coalesce(p_pinned, false);
end;
$$;

revoke all on function public.toggle_chat_message_pin(uuid, boolean) from public, anon;
grant execute on function public.toggle_chat_message_pin(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Automations: depth-counter loop guard, membership check on assign, & assignee_changed trigger
-- ---------------------------------------------------------------------------
create or replace function public.execute_task_automation_rules(
  p_task public.tasks,
  p_triggers text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_depth integer;
  v_ws uuid;
  v_auto public.automations%rowtype;
  v_action jsonb;
  v_user uuid;
  v_exec jsonb;
  v_actor uuid;
  v_tag_name text;
  v_tag_id uuid;
  v_comment_body text;
begin
  if coalesce(array_length(p_triggers, 1), 0) = 0 then
    return;
  end if;

  v_depth := coalesce(nullif(current_setting('clickup.automation_depth', true), ''), '0')::integer;
  if v_depth >= 3 then
    return;
  end if;

  v_ws := public.task_workspace_id(p_task.id);
  if v_ws is null then
    return;
  end if;

  v_actor := coalesce(auth.uid(), p_task.creator_id);
  perform set_config('clickup.automation_depth', (v_depth + 1)::text, true);

  begin
    for v_auto in
      select * from public.automations a
      where a.workspace_id = v_ws
        and a.enabled
        and a.trigger_kind = any(p_triggers)
    loop
      if not public.eval_automation_conditions(v_auto.conditions, p_task) then
        continue;
      end if;

      v_exec := '[]'::jsonb;

      for v_action in select value from jsonb_array_elements(coalesce(v_auto.actions, '[]'::jsonb))
      loop
        if v_action->>'type' = 'assign'
           and coalesce(v_action->>'user_id', '') ~ '^[0-9a-fA-F-]{36}$' then
          v_user := (v_action->>'user_id')::uuid;
          if public.inbox_recipient_is_member(v_ws, v_user) then
            insert into public.task_assignees (task_id, user_id)
            values (p_task.id, v_user)
            on conflict (task_id, user_id) do nothing;
            v_exec := v_exec || jsonb_build_array('assign');
          end if;

        elsif v_action->>'type' = 'set_status'
           and nullif(btrim(coalesce(v_action->>'status', '')), '') is not null then
          update public.tasks set status = btrim(v_action->>'status') where id = p_task.id;
          v_exec := v_exec || jsonb_build_array('set_status:' || btrim(v_action->>'status'));

        elsif v_action->>'type' = 'set_priority'
           and nullif(btrim(coalesce(v_action->>'priority', '')), '') is not null then
          update public.tasks set priority = btrim(v_action->>'priority') where id = p_task.id;
          v_exec := v_exec || jsonb_build_array('set_priority:' || btrim(v_action->>'priority'));

        elsif v_action->>'type' = 'comment'
           and v_actor is not null
           and nullif(btrim(coalesce(v_action->>'body', '')), '') is not null then
          v_comment_body := left(btrim(v_action->>'body'), 4000);
          insert into public.comments (workspace_id, task_id, author_id, body_text, body_html)
          values (v_ws, p_task.id, v_actor, v_comment_body, '<p>' || replace(replace(v_comment_body, '<', '&lt;'), '>', '&gt;') || '</p>');
          v_exec := v_exec || jsonb_build_array('comment');

        elsif v_action->>'type' = 'add_tag'
           and nullif(btrim(coalesce(v_action->>'tag', '')), '') is not null then
          v_tag_name := left(btrim(v_action->>'tag'), 50);
          select tg.id into v_tag_id
          from public.tags tg
          where tg.workspace_id = v_ws and lower(tg.name) = lower(v_tag_name)
          limit 1;
          if v_tag_id is null then
            insert into public.tags (workspace_id, name, color)
            values (v_ws, v_tag_name, '#5F55EE')
            returning id into v_tag_id;
          end if;
          insert into public.task_tags (task_id, tag_id)
          values (p_task.id, v_tag_id)
          on conflict (task_id, tag_id) do nothing;
          v_exec := v_exec || jsonb_build_array('add_tag:' || v_tag_name);

        elsif v_action->>'type' = 'inbox'
           and coalesce(v_action->>'user_id', '') ~ '^[0-9a-fA-F-]{36}$' then
          v_user := (v_action->>'user_id')::uuid;
          if public.inbox_recipient_is_member(v_ws, v_user) then
            perform public.record_inbox_item(
              v_ws,
              v_user,
              v_actor,
              'assignment',
              coalesce(nullif(v_action->>'title', ''), 'Automation update: ' || p_task.task_name),
              p_task.id,
              null
            );
            v_exec := v_exec || jsonb_build_array('inbox');
          end if;
        end if;
      end loop;

      insert into public.automation_runs (automation_id, task_id, status, detail, actions_executed)
      values (
        v_auto.id,
        p_task.id,
        'succeeded',
        'Triggered on ' || v_auto.trigger_kind || ' for ' || left(p_task.task_name, 120),
        v_exec
      );
    end loop;
  exception when others then
    perform set_config('clickup.automation_depth', v_depth::text, true);
    raise;
  end;

  perform set_config('clickup.automation_depth', v_depth::text, true);
end;
$$;

create or replace function public.run_task_automations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_triggers text[] := '{}';
begin
  if tg_op = 'INSERT' then
    v_triggers := array['task_created'];
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      v_triggers := array_append(v_triggers, 'status_changed');
    end if;
    if new.priority is distinct from old.priority then
      v_triggers := array_append(v_triggers, 'priority_changed');
    end if;
  end if;

  if coalesce(array_length(v_triggers, 1), 0) > 0 then
    perform public.execute_task_automation_rules(new, v_triggers);
  end if;
  return new;
end;
$$;

create or replace function public.run_assignee_automations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
  v_task_id uuid;
begin
  v_task_id := case when tg_op = 'DELETE' then old.task_id else new.task_id end;
  select * into v_task from public.tasks t where t.id = v_task_id and t.deleted_at is null limit 1;
  if v_task.id is not null then
    perform public.execute_task_automation_rules(v_task, array['assignee_changed']);
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists task_assignees_run_automations on public.task_assignees;
create trigger task_assignees_run_automations
  after insert or delete on public.task_assignees
  for each row execute function public.run_assignee_automations();

-- ---------------------------------------------------------------------------
-- 5. Enrich read_shared_whiteboard (include item style) & read_shared_dashboard (live metrics)
-- ---------------------------------------------------------------------------
create or replace function public.read_shared_whiteboard(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_board public.whiteboards%rowtype;
  v_items jsonb;
begin
  if p_token is null then
    return null;
  end if;

  select * into v_board
  from public.whiteboards w
  where w.public_share_token = p_token
    and w.public_share_enabled = true
  limit 1;

  if v_board.id is null then
    return null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'whiteboardId', i.whiteboard_id,
        'kind', i.kind,
        'x', i.x,
        'y', i.y,
        'width', i.width,
        'height', i.height,
        'zIndex', i.z_index,
        'groupId', i.group_id,
        'textContent', i.text_content,
        'color', i.color,
        'points', i.points,
        'fromItemId', i.from_item_id,
        'toItemId', i.to_item_id,
        'imageUrl', i.image_url,
        'frameOrder', i.frame_order,
        'rotation', i.rotation,
        'locked', i.locked,
        'meta', i.meta,
        'style', coalesce(i.meta->'style', '{}'::jsonb)
      )
      order by i.z_index asc, i.created_at asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.whiteboard_items i
  where i.whiteboard_id = v_board.id;

  return jsonb_build_object(
    'id', v_board.id,
    'title', v_board.title,
    'viewport', v_board.viewport,
    'updatedAt', v_board.updated_at,
    'items', v_items
  );
end;
$$;

revoke all on function public.read_shared_whiteboard(uuid) from public;
grant execute on function public.read_shared_whiteboard(uuid) to anon, authenticated;

create or replace function public.read_shared_dashboard(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_dash public.dashboards%rowtype;
  v_widgets jsonb;
  v_total integer := 0;
  v_completed integer := 0;
  v_overdue integer := 0;
  v_by_status jsonb := '[]'::jsonb;
  v_by_priority jsonb := '[]'::jsonb;
  v_tasks jsonb := '[]'::jsonb;
  v_time_minutes numeric := 0;
begin
  if p_token is null then
    return null;
  end if;

  select * into v_dash
  from public.dashboards d
  where d.public_share_token = p_token
    and d.public_share_enabled = true
  limit 1;

  if v_dash.id is null then
    return null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', w.id,
        'kind', w.kind,
        'title', w.title,
        'layout', w.layout,
        'config', w.config
      )
      order by w.position asc
    ),
    '[]'::jsonb
  )
  into v_widgets
  from public.dashboard_widgets w
  where w.dashboard_id = v_dash.id;

  -- Aggregate live non-private workspace tasks safely for public dashboard view
  with visible_tasks as (
    select t.id, t.task_name, t.status, t.priority, t.due_date, l.name as list_name
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = v_dash.workspace_id
      and coalesce(s.is_private, false) = false
      and coalesce(l.is_private, false) = false
      and coalesce(l.is_personal, false) = false
      and coalesce(t.is_private, false) = false
      and t.deleted_at is null
      and t.archived_at is null
  )
  select
    count(*)::integer,
    count(*) filter (where lower(status) in ('completed', 'done', 'closed'))::integer,
    count(*) filter (where due_date is not null and due_date < now() and lower(status) not in ('completed', 'done', 'closed'))::integer
  into v_total, v_completed, v_overdue
  from visible_tasks;

  with visible_tasks as (
    select t.status
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = v_dash.workspace_id
      and coalesce(s.is_private, false) = false
      and coalesce(l.is_private, false) = false
      and coalesce(l.is_personal, false) = false
      and coalesce(t.is_private, false) = false
      and t.deleted_at is null
      and t.archived_at is null
  )
  select coalesce(
    jsonb_agg(jsonb_build_object('name', st, 'value', cnt) order by cnt desc),
    '[]'::jsonb
  )
  into v_by_status
  from (
    select coalesce(nullif(status, ''), 'todo') as st, count(*)::integer as cnt
    from visible_tasks
    group by 1
  ) sub;

  with visible_tasks as (
    select t.priority
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = v_dash.workspace_id
      and coalesce(s.is_private, false) = false
      and coalesce(l.is_private, false) = false
      and coalesce(l.is_personal, false) = false
      and coalesce(t.is_private, false) = false
      and t.deleted_at is null
      and t.archived_at is null
  )
  select coalesce(
    jsonb_agg(jsonb_build_object('name', pr, 'value', cnt) order by cnt desc),
    '[]'::jsonb
  )
  into v_by_priority
  from (
    select coalesce(nullif(priority, ''), 'none') as pr, count(*)::integer as cnt
    from visible_tasks
    group by 1
  ) sub;

  with visible_tasks as (
    select t.id, t.task_name, t.status, t.priority, t.due_date, l.name as list_name, t.updated_at
    from public.tasks t
    join public.lists l on l.id = t.list_id
    join public.spaces s on s.id = l.space_id
    where s.workspace_id = v_dash.workspace_id
      and coalesce(s.is_private, false) = false
      and coalesce(l.is_private, false) = false
      and coalesce(l.is_personal, false) = false
      and coalesce(t.is_private, false) = false
      and t.deleted_at is null
      and t.archived_at is null
    order by t.updated_at desc
    limit 25
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'name', task_name,
        'status', status,
        'priority', priority,
        'dueDate', due_date,
        'listName', list_name
      )
    ),
    '[]'::jsonb
  )
  into v_tasks
  from visible_tasks;

  select coalesce(
    round(sum(extract(epoch from (te.ended_at - te.started_at)) / 60.0)),
    0
  )
  into v_time_minutes
  from public.time_entries te
  where te.workspace_id = v_dash.workspace_id
    and te.ended_at is not null;

  return jsonb_build_object(
    'id', v_dash.id,
    'title', v_dash.title,
    'updatedAt', v_dash.updated_at,
    'widgets', v_widgets,
    'metrics', jsonb_build_object(
      'total', v_total,
      'open', greatest(0, v_total - v_completed),
      'completed', v_completed,
      'overdue', v_overdue,
      'timeTrackedMinutes', v_time_minutes,
      'byStatus', v_by_status,
      'byPriority', v_by_priority,
      'tasks', v_tasks
    )
  );
end;
$$;

revoke all on function public.read_shared_dashboard(uuid) from public;
grant execute on function public.read_shared_dashboard(uuid) to anon, authenticated;
