import { updateExistingTask } from "@/lib/supabase/data";
import type { Task } from "@/types/domain";

export const updateTask = async (
  task: Task,
  workspaceId: string,
  spaceId: string,
  listId: string,
  selectedTaskId: string
) => updateExistingTask(task, workspaceId, spaceId, listId, selectedTaskId);
