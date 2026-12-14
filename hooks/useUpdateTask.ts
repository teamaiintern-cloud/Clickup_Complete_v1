import { useData } from "@/components/providers/DataProvider/DataProvider";
import { useTaskFormContext } from "@/components/providers/FormProviders/TaskFormProvider";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateTask } from "@/lib/actions/task/updateTask";
import { updateTaskExtendedFields } from "@/lib/supabase/taskLifecycle";
import useGetCurrentWorkspace from "./useGetCurrentWorkspace";
import { Task } from "@/types/domain";

export const useUpdateTask = () => {
  const { formData, setFormData } = useTaskFormContext();
  const { listId, spaceId, taskId: ctxTaskId } = useData();
  const { workspaceId } = useGetCurrentWorkspace();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (override?: Partial<Task>) => {
      const effectiveId = override?.id || formData.id || ctxTaskId || "";
      if (!effectiveId) {
        throw new Error("Missing task id.");
      }

      // When caller passes a surgical override (e.g., status, priority, taskName, details)
      // without assignees, patch ONLY those columns so concurrent Start/Due Date or
      // Time Estimate edits are NEVER overwritten by stale TaskFormContext state.
      if (override && Object.keys(override).length > 0 && override.assignees === undefined) {
        const patch: Parameters<typeof updateTaskExtendedFields>[1] = {};
        if (override.taskName !== undefined) patch.taskName = override.taskName;
        if (override.details !== undefined) patch.details = override.details;
        if (override.status !== undefined) patch.status = override.status;
        if (override.statusId !== undefined) patch.statusId = override.statusId;
        if (override.statusGroup !== undefined) patch.statusGroup = override.statusGroup;
        if (override.statusLabel !== undefined) patch.statusLabel = override.statusLabel;
        if (override.priority !== undefined) patch.priority = override.priority;
        if (override.startDate !== undefined) patch.startDate = override.startDate;
        if (override.dueDate !== undefined) patch.dueDate = override.dueDate;
        if (override.timeEstimateMinutes !== undefined)
          patch.timeEstimateMinutes = override.timeEstimateMinutes;
        if (override.durationMinutes !== undefined)
          patch.durationMinutes = override.durationMinutes;
        if (override.isPrivate !== undefined) patch.isPrivate = override.isPrivate;
        if (override.recurrenceRule !== undefined)
          patch.recurrenceRule = override.recurrenceRule;

        if (Object.keys(patch).length > 0) {
          await updateTaskExtendedFields(effectiveId, patch);
          if (formData.id === effectiveId) {
            setFormData({ ...formData, ...override });
          }
          return;
        }
      }

      const cachedTask = queryClient.getQueryData<Task>(["task", effectiveId]);
      const base = cachedTask ? { ...formData, ...cachedTask } : formData;
      const merged = { ...base, ...(override ?? {}) } as Task & { id?: string };
      return await updateTask(
        { ...merged, id: effectiveId } as Task & { id: string },
        workspaceId as string,
        spaceId,
        listId,
        effectiveId
      );
    },

    onMutate: async (override?: Partial<Task>) => {
      const effectiveId = override?.id || formData.id || ctxTaskId || "";
      if (!effectiveId) return { previousTask: undefined, effectiveId: "" };
      await queryClient.cancelQueries({ queryKey: ["task", effectiveId] });

      const previousTask = queryClient.getQueryData<Task>(["task", effectiveId]);

      queryClient.setQueryData<Task>(["task", effectiveId], (old) => {
        if (old && override) {
          return { ...old, ...override };
        }
        const next = { ...formData, ...(override ?? {}) };
        return old ? { ...old, ...next } : (next as Task);
      });

      return { previousTask, effectiveId };
    },

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["myTasks"] });
      queryClient.invalidateQueries({ queryKey: ["spaceOverview"] });
      queryClient.invalidateQueries({ queryKey: ["folderOverview"] });
      queryClient.invalidateQueries({ queryKey: ["folderView"] });
      queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] });
    },

    onError: (_err, _override, context) => {
      if (context?.previousTask && context.effectiveId) {
        queryClient.setQueryData(["task", context.effectiveId], context.previousTask);
      }
      console.error("Error when updating the task");
    },

    onSettled: (_data, _error, _override, context) => {
      const effectiveId = context?.effectiveId || formData.id || ctxTaskId || "";
      if (effectiveId) {
        queryClient.invalidateQueries({ queryKey: ["task", effectiveId] });
      }
    },
  });
};
