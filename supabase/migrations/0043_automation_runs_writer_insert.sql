-- 0043_automation_runs_writer_insert.sql
-- Allows authorized workspace writers to record manual Test Run audit rows in public.automation_runs.

drop policy if exists automation_runs_insert_writer on public.automation_runs;
create policy automation_runs_insert_writer on public.automation_runs
  for insert to authenticated
  with check (
    exists (
      select 1 from public.automations a
      where a.id = automation_id
        and a.workspace_id in (select public.current_workspace_ids())
        and public.can_write_workspace(a.workspace_id)
    )
  );
