-- 0049_fix_rls_member_helper.sql
-- Switches meeting_invitees_insert and team_members_insert RLS policies from the
-- internal trigger-only _user_belongs_to_workspace helper to the authenticated-callable
-- public.inbox_recipient_is_member(workspace_id, user_id) helper.
-- Zero USING (true) / WITH CHECK (true) policies.

drop policy if exists team_members_insert on public.team_members;
create policy team_members_insert on public.team_members
  for insert to authenticated
  with check (
    exists (
      select 1 from public.teams t
      where t.id = team_id
        and public.is_workspace_admin(t.workspace_id)
        and public.inbox_recipient_is_member(t.workspace_id, team_members.user_id)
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
        and public.inbox_recipient_is_member(m.workspace_id, meeting_invitees.user_id)
    )
  );
