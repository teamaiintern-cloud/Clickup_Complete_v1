import { useData } from "@/context/DataProvider/DataProvider";
import { useTaskFormContext } from "@/context/FormProviders/TaskFormProvider";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateTask } from "@/app/server-actions/task/updateTask";
import useGetCurrentWorkspace from "./useGetCurrentWorkspace";
import { Task } from "@/app/server-actions/types";

export const useUpdateTask = () => {
  const { formData } = useTaskFormContext();
  const { listId, spaceId, taskId: ctxTaskId } = useData();
  const { workspaceId } = useGetCurrentWorkspace();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (override?: Partial<Task>) => {
      const merged = { ...formData, ...(override ?? {}) } as Task & { id?: string };
      const effectiveId = merged.id || ctxTaskId || "";
      if (!effectiveId) {
        throw new Error("Missing task id.");
      }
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
        const next = { ...formData, ...(override ?? {}) };
        return old ? { ...old, ...next } : (next as Task);
      });

      return { previousTask, effectiveId };
    },

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["spaceOverview"] });
      queryClient.invalidateQueries({ queryKey: ["folderOverview"] });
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
