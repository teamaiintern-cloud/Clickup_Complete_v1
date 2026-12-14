-- 0042_skills_automations_home_upgrade.sql
-- Additive enhancements for ClickUp 4.0 Skills Studio, Scoped Automations, and Home Manage Cards.
-- Preserves all existing RLS policies on public.skills, public.automations, and public.user_workspace_settings.

-- 1. Rich metadata columns on public.skills (existing workspace/user RLS policies continue to govern all rows)
alter table public.skills
  add column if not exists description text not null default '',
  add column if not exists category text not null default 'Custom Skills',
  add column if not exists icon text not null default 'sparkles',
  add column if not exists accent_color text not null default '#7b68ee',
  add column if not exists trigger_command text not null default '',
  add column if not exists output_format text not null default 'markdown',
  add column if not exists is_active boolean not null default true,
  add column if not exists usage_count integer not null default 0,
  add column if not exists last_run_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'skills_usage_count_non_negative'
  ) then
    alter table public.skills
      add constraint skills_usage_count_non_negative check (usage_count >= 0);
  end if;
end $$;

-- 2. Optional Space/Folder/List scoping columns on public.automations
alter table public.automations
  add column if not exists scope_type text not null default 'workspace',
  add column if not exists scope_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'automations_scope_type_check'
  ) then
    alter table public.automations
      add constraint automations_scope_type_check
      check (scope_type in ('workspace', 'space', 'folder', 'list'));
  end if;
end $$;

-- 3. Home Manage Cards customization config on public.user_workspace_settings
alter table public.user_workspace_settings
  add column if not exists home_config jsonb not null default '{}'::jsonb;
