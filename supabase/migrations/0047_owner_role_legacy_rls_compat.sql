-- 0047_owner_role_legacy_rls_compat.sql
-- Ensures legacy 0009 custom_field_* SELECT policies include the OWNER role
-- alongside ADMIN and MEMBER when hide_from_guests = true.
-- Zero USING (true) / WITH CHECK (true) policies.

drop policy if exists custom_field_definitions_select on public.custom_field_definitions;
create policy custom_field_definitions_select on public.custom_field_definitions
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (
      hide_from_guests = false
      or public.can_write_workspace(workspace_id)
    )
  );

drop policy if exists custom_field_options_select on public.custom_field_options;
create policy custom_field_options_select on public.custom_field_options
  for select to authenticated
  using (
    exists (
      select 1
      from public.custom_field_definitions d
      where d.id = field_id
        and d.workspace_id in (select public.current_workspace_ids())
        and (
          d.hide_from_guests = false
          or public.can_write_workspace(d.workspace_id)
        )
    )
  );

drop policy if exists custom_field_values_select on public.custom_field_values;
create policy custom_field_values_select on public.custom_field_values
  for select to authenticated
  using (
    public.can_view_task(task_id)
    and exists (
      select 1
      from public.custom_field_definitions d
      where d.id = field_id
        and (
          d.hide_from_guests = false
          or public.can_write_workspace(d.workspace_id)
        )
    )
  );
