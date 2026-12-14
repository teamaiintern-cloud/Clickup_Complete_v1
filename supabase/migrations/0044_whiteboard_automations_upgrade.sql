-- 0044_whiteboard_automations_upgrade.sql
-- Additive schema & trigger enhancements for:
--   1. Whiteboard hexagon shape support on public.whiteboard_items
--   2. Expanded ClickUp Automations (12 triggers, scoped execution, multi-condition AND/OR,
--      multi-action chains, relative due dates, variable interpolation, before/after audit trace)
-- Preserves all existing RLS policies (zero USING (true) / WITH CHECK (true)).

-- ---------------------------------------------------------------------------
-- 1. Whiteboard hexagon shape support
-- ---------------------------------------------------------------------------
alter table public.whiteboard_items drop constraint if exists whiteboard_items_kind_check;
alter table public.whiteboard_items
  add constraint whiteboard_items_kind_check check (
    kind in (
      'rect', 'rounded_rect', 'ellipse', 'diamond', 'triangle', 'hexagon',
      'pill', 'star', 'parallelogram', 'cylinder', 'callout',
      'sticky', 'freehand', 'highlighter', 'text', 'frame',
      'image', 'connector', 'embed', 'comment_pin', 'mindmap'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Automations expanded triggers + before/after audit trace columns
-- ---------------------------------------------------------------------------
alter table public.automations drop constraint if exists automations_trigger_check;
alter table public.automations
  add constraint automations_trigger_check check (
    trigger_kind in (
      'task_created',
      'status_changed',
      'priority_changed',
      'assignee_changed',
      'due_date_changed',
      'due_date_arrived',
      'start_date_changed',
      'estimate_changed',
      'tag_added',
      'tag_removed',
      'comment_added',
      'subtasks_completed',
      'task_moved'
    )
  );

alter table public.automation_templates drop constraint if exists automation_templates_trigger_check;
alter table public.automation_templates
  add constraint automation_templates_trigger_check check (
    trigger_kind in (
      'task_created',
      'status_changed',
      'priority_changed',
      'assignee_changed',
      'due_date_changed',
      'due_date_arrived',
      'start_date_changed',
      'estimate_changed',
      'tag_added',
      'tag_removed',
      'comment_added',
      'subtasks_completed',
      'task_moved'
    )
  );

alter table public.automation_runs
  add column if not exists before_state jsonb not null default '{}'::jsonb,
  add column if not exists after_state jsonb not null default '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- 3. Upgraded condition evaluator (AND/OR + assignee, tag, dates, estimate)
-- ---------------------------------------------------------------------------
create or replace function public.eval_automation_conditions(
  p_conditions jsonb,
  p_task public.tasks
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_combinator text;
  v_rule jsonb;
  v_field text;
  v_op text;
  v_val text;
  v_actual text;
  v_num_actual numeric;
  v_num_val numeric;
  v_match boolean;
  v_has_rules boolean := false;
begin
  if p_conditions is null or p_conditions = '{}'::jsonb then
    return true;
  end if;

  -- Legacy flat keys
  if p_conditions ? 'list_id' and nullif(p_conditions->>'list_id', '') is not null then
    if (p_conditions->>'list_id') is distinct from p_task.list_id::text then
      return false;
    end if;
  end if;
  if p_conditions ? 'status' and nullif(p_conditions->>'status', '') is not null then
    if lower(p_conditions->>'status') is distinct from lower(coalesce(p_task.status, '')) then
      return false;
    end if;
  end if;
  if p_conditions ? 'priority' and nullif(p_conditions->>'priority', '') is not null then
    if lower(p_conditions->>'priority') is distinct from lower(coalesce(p_task.priority, '')) then
      return false;
    end if;
  end if;

  -- V2/V3 structured AND/OR rules
  if p_conditions ? 'rules' and jsonb_typeof(p_conditions->'rules') = 'array' then
    v_combinator := upper(coalesce(p_conditions->>'combinator', 'AND'));
    for v_rule in select value from jsonb_array_elements(p_conditions->'rules') loop
      v_has_rules := true;
      v_field := lower(coalesce(v_rule->>'field', ''));
      v_op := lower(coalesce(v_rule->>'operator', 'eq'));
      v_val := coalesce(v_rule->>'value', '');
      v_match := false;

      if v_field = 'assignee' then
        if v_op = 'is_set' then
          v_match := exists (select 1 from public.task_assignees ta where ta.task_id = p_task.id);
        elsif v_op = 'is_empty' then
          v_match := not exists (select 1 from public.task_assignees ta where ta.task_id = p_task.id);
        elsif v_op = 'neq' then
          v_match := not exists (
            select 1 from public.task_assignees ta
            where ta.task_id = p_task.id and ta.user_id::text = v_val
          );
        else
          v_match := exists (
            select 1 from public.task_assignees ta
            where ta.task_id = p_task.id and ta.user_id::text = v_val
          );
        end if;
      elsif v_field = 'tag' then
        if v_op = 'is_set' then
          v_match := exists (select 1 from public.task_tags tt where tt.task_id = p_task.id);
        elsif v_op = 'is_empty' then
          v_match := not exists (select 1 from public.task_tags tt where tt.task_id = p_task.id);
        elsif v_op = 'neq' or v_op = 'not_contains' then
          v_match := not exists (
            select 1 from public.task_tags tt
            join public.tags tg on tg.id = tt.tag_id
            where tt.task_id = p_task.id and lower(tg.name) = lower(v_val)
          );
        else
          v_match := exists (
            select 1 from public.task_tags tt
            join public.tags tg on tg.id = tt.tag_id
            where tt.task_id = p_task.id
              and (
                (v_op = 'contains' and position(lower(v_val) in lower(tg.name)) > 0)
                or (v_op <> 'contains' and lower(tg.name) = lower(v_val))
              )
          );
        end if;
      elsif v_field in ('time_estimate', 'time_estimate_minutes') then
        v_num_actual := coalesce(p_task.time_estimate_minutes, 0);
        v_num_val := case when v_val ~ '^[0-9]+(\.[0-9]+)?$' then v_val::numeric else 0 end;
        if v_op = 'is_set' then
          v_match := coalesce(p_task.time_estimate_minutes, 0) > 0;
        elsif v_op = 'is_empty' then
          v_match := coalesce(p_task.time_estimate_minutes, 0) = 0;
        elsif v_op = 'gt' then
          v_match := v_num_actual > v_num_val;
        elsif v_op = 'lt' then
          v_match := v_num_actual < v_num_val;
        elsif v_op = 'neq' then
          v_match := v_num_actual <> v_num_val;
        else
          v_match := v_num_actual = v_num_val;
        end if;
      elsif v_field = 'due_date' then
        if v_op = 'is_set' then
          v_match := p_task.due_date is not null;
        elsif v_op = 'is_empty' then
          v_match := p_task.due_date is null;
        else
          v_actual := coalesce(to_char(p_task.due_date at time zone 'UTC', 'YYYY-MM-DD'), '');
          if v_op = 'neq' then v_match := v_actual is distinct from v_val;
          elsif v_op = 'gt' then v_match := v_actual > v_val;
          elsif v_op = 'lt' then v_match := v_actual <> '' and v_actual < v_val;
          else v_match := v_actual = v_val;
          end if;
        end if;
      else
        if v_field = 'status' then
          v_actual := coalesce(p_task.status, '');
        elsif v_field = 'priority' then
          v_actual := coalesce(p_task.priority, '');
        elsif v_field = 'list_id' then
          v_actual := coalesce(p_task.list_id::text, '');
        elsif v_field = 'task_name' then
          v_actual := coalesce(p_task.task_name, '');
        else
          v_actual := '';
        end if;

        if v_op = 'is_set' then
          v_match := btrim(v_actual) <> '';
        elsif v_op = 'is_empty' then
          v_match := btrim(v_actual) = '';
        elsif v_op = 'neq' then
          v_match := lower(v_actual) is distinct from lower(v_val);
        elsif v_op = 'contains' then
          v_match := position(lower(v_val) in lower(v_actual)) > 0;
        elsif v_op = 'not_contains' then
          v_match := position(lower(v_val) in lower(v_actual)) = 0;
        else
          v_match := lower(v_actual) = lower(v_val);
        end if;
      end if;

      if v_combinator = 'OR' and v_match then
        return true;
      end if;
      if v_combinator <> 'OR' and not v_match then
        return false;
      end if;
    end loop;

    if v_has_rules then
      return v_combinator <> 'OR';
    end if;
  end if;

  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Upgraded Automation Executor (scope, from/to transitions, extended actions, before/after trace)
-- ---------------------------------------------------------------------------
create or replace function public.execute_task_automation_rules(
  p_task public.tasks,
  p_triggers text[],
  p_prev_task public.tasks default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_depth integer;
  v_ws uuid;
  v_space_id uuid;
  v_folder_id uuid;
  v_auto public.automations%rowtype;
  v_action jsonb;
  v_user uuid;
  v_exec jsonb;
  v_actor uuid;
  v_tag_name text;
  v_tag_id uuid;
  v_comment_body text;
  v_target_list uuid;
  v_due_spec text;
  v_due_ts timestamptz;
  v_est_mins integer;
  v_subtask_name text;
  v_from_filter text;
  v_to_filter text;
  v_before jsonb;
  v_after jsonb;
  v_latest public.tasks%rowtype;
begin
  if coalesce(array_length(p_triggers, 1), 0) = 0 then
    return;
  end if;

  v_depth := coalesce(nullif(current_setting('clickup.automation_depth', true), ''), '0')::integer;
  if v_depth >= 3 then
    return;
  end if;

  select s.workspace_id, l.space_id, l.folder_id
    into v_ws, v_space_id, v_folder_id
  from public.lists l
  join public.spaces s on s.id = l.space_id
  where l.id = p_task.list_id
  limit 1;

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
      -- Enforce Space / Folder / List scope
      if v_auto.scope_type = 'list' and v_auto.scope_id is not null and v_auto.scope_id <> p_task.list_id then
        continue;
      elsif v_auto.scope_type = 'folder' and v_auto.scope_id is not null and v_auto.scope_id is distinct from v_folder_id then
        continue;
      elsif v_auto.scope_type = 'space' and v_auto.scope_id is not null and v_auto.scope_id is distinct from v_space_id then
        continue;
      end if;

      -- Optional trigger From / To transition filter
      v_from_filter := lower(btrim(coalesce(v_auto.conditions->>'triggerFrom', '')));
      v_to_filter := lower(btrim(coalesce(v_auto.conditions->>'triggerTo', '')));
      if v_auto.trigger_kind = 'status_changed' then
        if v_from_filter <> '' and p_prev_task.id is not null and lower(coalesce(p_prev_task.status, '')) <> v_from_filter then
          continue;
        end if;
        if v_to_filter <> '' and lower(coalesce(p_task.status, '')) <> v_to_filter then
          continue;
        end if;
      elsif v_auto.trigger_kind = 'priority_changed' then
        if v_from_filter <> '' and p_prev_task.id is not null and lower(coalesce(p_prev_task.priority, '')) <> v_from_filter then
          continue;
        end if;
        if v_to_filter <> '' and lower(coalesce(p_task.priority, '')) <> v_to_filter then
          continue;
        end if;
      end if;

      if not public.eval_automation_conditions(v_auto.conditions, p_task) then
        continue;
      end if;

      v_before := jsonb_build_object(
        'status', coalesce(p_task.status, 'todo'),
        'priority', coalesce(nullif(p_task.priority, ''), 'none'),
        'due_date', coalesce(to_char(p_task.due_date at time zone 'UTC', 'YYYY-MM-DD'), ''),
        'time_estimate_minutes', coalesce(p_task.time_estimate_minutes, 0)
      );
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

        elsif v_action->>'type' = 'set_due_date'
           and nullif(btrim(coalesce(v_action->>'due_date', '')), '') is not null then
          v_due_spec := lower(btrim(v_action->>'due_date'));
          v_due_ts := null;
          if v_due_spec = 'today' then
            v_due_ts := date_trunc('day', now() at time zone 'UTC') + interval '12 hours';
          elsif v_due_spec = 'tomorrow' or v_due_spec = '+1d' then
            v_due_ts := date_trunc('day', now() at time zone 'UTC') + interval '1 day 12 hours';
          elsif v_due_spec ~ '^\+[0-9]+d$' then
            v_due_ts := date_trunc('day', now() at time zone 'UTC')
              + (substring(v_due_spec from '^\+([0-9]+)d$')::integer * interval '1 day')
              + interval '12 hours';
          elsif v_due_spec ~ '^\+[0-9]+w$' then
            v_due_ts := date_trunc('day', now() at time zone 'UTC')
              + (substring(v_due_spec from '^\+([0-9]+)w$')::integer * interval '7 days')
              + interval '12 hours';
          elsif v_due_spec ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then
            v_due_ts := (left(v_due_spec, 10) || 'T12:00:00Z')::timestamptz;
          end if;
          if v_due_ts is not null then
            update public.tasks set due_date = v_due_ts where id = p_task.id;
            v_exec := v_exec || jsonb_build_array('set_due_date:' || to_char(v_due_ts at time zone 'UTC', 'YYYY-MM-DD'));
          end if;

        elsif v_action->>'type' = 'set_estimate'
           and coalesce(v_action->>'minutes', '') ~ '^[0-9]+$' then
          v_est_mins := (v_action->>'minutes')::integer;
          update public.tasks set time_estimate_minutes = v_est_mins where id = p_task.id;
          v_exec := v_exec || jsonb_build_array('set_estimate:' || v_est_mins::text);

        elsif v_action->>'type' = 'move_list'
           and coalesce(v_action->>'list_id', '') ~ '^[0-9a-fA-F-]{36}$' then
          v_target_list := (v_action->>'list_id')::uuid;
          if exists (
            select 1 from public.lists l2
            join public.spaces s2 on s2.id = l2.space_id
            where l2.id = v_target_list and s2.workspace_id = v_ws and l2.deleted_at is null
          ) then
            update public.tasks set list_id = v_target_list where id = p_task.id;
            v_exec := v_exec || jsonb_build_array('move_list');
          end if;

        elsif v_action->>'type' = 'create_subtask'
           and nullif(btrim(coalesce(v_action->>'name', '')), '') is not null then
          v_subtask_name := left(btrim(v_action->>'name'), 200);
          insert into public.subtasks (task_id, name, status, priority, position)
          values (p_task.id, v_subtask_name, 'todo', '', 0);
          v_exec := v_exec || jsonb_build_array('create_subtask:' || v_subtask_name);

        elsif v_action->>'type' = 'comment'
           and v_actor is not null
           and nullif(btrim(coalesce(v_action->>'body', '')), '') is not null then
          v_comment_body := btrim(v_action->>'body');
          v_comment_body := replace(v_comment_body, '{{task_name}}', coalesce(p_task.task_name, 'Task'));
          v_comment_body := replace(v_comment_body, '{{status}}', initcap(replace(coalesce(p_task.status, 'todo'), '_', ' ')));
          v_comment_body := replace(v_comment_body, '{{priority}}', initcap(coalesce(nullif(p_task.priority, ''), 'None')));
          v_comment_body := replace(v_comment_body, '{{due_date}}', coalesce(to_char(p_task.due_date at time zone 'UTC', 'YYYY-MM-DD'), 'Unscheduled'));
          v_comment_body := left(v_comment_body, 4000);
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

        elsif v_action->>'type' = 'remove_tag'
           and nullif(btrim(coalesce(v_action->>'tag', '')), '') is not null then
          v_tag_name := left(btrim(v_action->>'tag'), 50);
          delete from public.task_tags tt
          using public.tags tg
          where tt.tag_id = tg.id
            and tt.task_id = p_task.id
            and tg.workspace_id = v_ws
            and lower(tg.name) = lower(v_tag_name);
          v_exec := v_exec || jsonb_build_array('remove_tag:' || v_tag_name);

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

      select * into v_latest from public.tasks where id = p_task.id limit 1;
      v_after := jsonb_build_object(
        'status', coalesce(v_latest.status, p_task.status, 'todo'),
        'priority', coalesce(nullif(v_latest.priority, ''), 'none'),
        'due_date', coalesce(to_char(v_latest.due_date at time zone 'UTC', 'YYYY-MM-DD'), ''),
        'time_estimate_minutes', coalesce(v_latest.time_estimate_minutes, 0)
      );

      insert into public.automation_runs (
        automation_id,
        task_id,
        status,
        detail,
        actions_executed,
        before_state,
        after_state
      )
      values (
        v_auto.id,
        p_task.id,
        'succeeded',
        'Executed on ' || initcap(replace(v_auto.trigger_kind, '_', ' ')) || ' for ' || left(p_task.task_name, 120),
        v_exec,
        v_before,
        v_after
      );
    end loop;
  exception when others then
    perform set_config('clickup.automation_depth', v_depth::text, true);
    raise;
  end;

  perform set_config('clickup.automation_depth', v_depth::text, true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Expanded task & related table triggers (dates, estimates, list move, tags, comments, subtasks)
-- ---------------------------------------------------------------------------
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
    perform public.execute_task_automation_rules(new, v_triggers, null);
    return new;
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      v_triggers := array_append(v_triggers, 'status_changed');
    end if;
    if new.priority is distinct from old.priority then
      v_triggers := array_append(v_triggers, 'priority_changed');
    end if;
    if new.due_date is distinct from old.due_date then
      v_triggers := array_append(v_triggers, 'due_date_changed');
    end if;
    if new.start_date is distinct from old.start_date then
      v_triggers := array_append(v_triggers, 'start_date_changed');
    end if;
    if new.time_estimate_minutes is distinct from old.time_estimate_minutes then
      v_triggers := array_append(v_triggers, 'estimate_changed');
    end if;
    if new.list_id is distinct from old.list_id then
      v_triggers := array_append(v_triggers, 'task_moved');
    end if;

    if coalesce(array_length(v_triggers, 1), 0) > 0 then
      perform public.execute_task_automation_rules(new, v_triggers, old);
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.run_tag_automations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
  v_task_id uuid;
  v_trigger text;
begin
  v_task_id := case when tg_op = 'DELETE' then old.task_id else new.task_id end;
  v_trigger := case when tg_op = 'DELETE' then 'tag_removed' else 'tag_added' end;
  select * into v_task from public.tasks t where t.id = v_task_id and t.deleted_at is null limit 1;
  if v_task.id is not null then
    perform public.execute_task_automation_rules(v_task, array[v_trigger], null);
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists task_tags_run_automations on public.task_tags;
create trigger task_tags_run_automations
  after insert or delete on public.task_tags
  for each row execute function public.run_tag_automations();

create or replace function public.run_comment_automations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
begin
  if new.task_id is null then
    return new;
  end if;
  select * into v_task from public.tasks t where t.id = new.task_id and t.deleted_at is null limit 1;
  if v_task.id is not null then
    perform public.execute_task_automation_rules(v_task, array['comment_added'], null);
  end if;
  return new;
end;
$$;

drop trigger if exists comments_run_automations on public.comments;
create trigger comments_run_automations
  after insert on public.comments
  for each row execute function public.run_comment_automations();

create or replace function public.run_subtask_automations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
  v_remaining integer;
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    select count(*) into v_remaining
    from public.subtasks s
    where s.task_id = new.task_id
      and s.deleted_at is null
      and lower(coalesce(s.status, 'todo')) not in ('completed', 'done', 'closed');

    if v_remaining = 0 then
      select * into v_task from public.tasks t where t.id = new.task_id and t.deleted_at is null limit 1;
      if v_task.id is not null then
        perform public.execute_task_automation_rules(v_task, array['subtasks_completed'], null);
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists subtasks_run_automations on public.subtasks;
create trigger subtasks_run_automations
  after insert or update of status on public.subtasks
  for each row execute function public.run_subtask_automations();
