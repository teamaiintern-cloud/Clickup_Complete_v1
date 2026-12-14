import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Task } from "@/types/domain";
import { createTask } from "@/lib/actions/task/createTask";

export const useCreateTask = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      formData,

      workspaceId,
      spaceId,
      listId,
    }: {
      formData: Task;
      userId: string;
      workspaceId: string;
      spaceId: string;
      listId: string;
    }) => {
      await createTask(formData, workspaceId, spaceId, listId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (error: unknown) => {
      console.error("Error creating task:", error);
    },
  });
};
