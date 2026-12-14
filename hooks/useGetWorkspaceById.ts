import { Workspace } from "@/types/domain";
import { getWorkspaceById } from "@/lib/actions/workspace/getWorkspaceById";
import { useQuery } from "@tanstack/react-query";

export const useGetWorkspaceById = (workspaceId: Workspace["id"]) => {
  return useQuery({
    queryKey: ["workspace", workspaceId],
    queryFn: async () => (await getWorkspaceById(workspaceId)) ?? null,
    enabled: Boolean(workspaceId),
  });
};
