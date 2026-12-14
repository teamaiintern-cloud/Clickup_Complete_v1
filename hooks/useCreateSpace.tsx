import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createSpace } from "@/lib/actions/space/createSpace";
import { useWorkspaceFormContext } from "@/components/providers/FormProviders/WorkspaceFormProvider";
import useGetCurrentWorkspace from "./useGetCurrentWorkspace";

export const useCreateSpace = () => {
  const queryClient = useQueryClient();
  const { formData } = useWorkspaceFormContext();
  const { workspaceId } = useGetCurrentWorkspace();

  return useMutation({
    mutationFn: async () => {
      if (!workspaceId) throw new Error("Workspace is undefined");
      await createSpace(formData as unknown as Parameters<typeof createSpace>[0], workspaceId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["spaces"] });
      if (workspaceId) {
        queryClient.invalidateQueries({ queryKey: ["hierarchy", workspaceId] });
      }
    },
    onError: (error: unknown) => {
      console.error("Error creating space:", error);
    },
  });
};
