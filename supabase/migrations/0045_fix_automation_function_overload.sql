-- 0045_fix_automation_function_overload.sql
-- Removes the superseded 2-argument overload of public.execute_task_automation_rules
-- so 2-argument callers (such as public.run_assignee_automations) resolve unambiguously
-- to the 3-argument function with default null p_prev_task introduced in 0044.

drop function if exists public.execute_task_automation_rules(public.tasks, text[]);
