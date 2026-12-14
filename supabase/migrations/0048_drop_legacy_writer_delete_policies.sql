-- 0048_drop_legacy_writer_delete_policies.sql
-- Removes legacy permissive *_delete_writer policies on spaces, folders, lists,
-- and tasks so the strict 3-tier RBAC DELETE policies from 0046 are authoritative
-- (Owner/Admin only for Spaces/Folders/Lists; Owner/Admin or creator for Tasks).
-- Zero USING (true) / WITH CHECK (true) policies.

drop policy if exists spaces_delete_writer on public.spaces;
drop policy if exists folders_delete_writer on public.folders;
drop policy if exists lists_delete_writer on public.lists;
drop policy if exists tasks_delete_writer on public.tasks;
