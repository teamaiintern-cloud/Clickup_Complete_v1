import { User, Workspace } from "@/types/domain";
import { getUsersForWorkspace } from "@/lib/actions/workspace/getUsersForWorkspace";
import { getWorkspacesForUser } from "@/lib/actions/workspace/getWorkspacesForUser";
import { useQuery } from "@tanstack/react-query";

export interface WorkspaceWithMembers extends Workspace {
  members: User[];
}

export const useGetWorkspacesForUser = (userId: User["id"]) => {
  const getWorkspacesWithNumberOfMembers = async () => {
    const userWorkspaces = (await getWorkspacesForUser(userId)) as
      | WorkspaceWithMembers[]
      | undefined;
    if (userWorkspaces) {
      const userWorkspacesPromises = userWorkspaces.map(async (singleWorkspace) => {
        const singleWorkspaceUsers = await getUsersForWorkspace(singleWorkspace.id);
        if (singleWorkspaceUsers !== undefined) {
          singleWorkspace["members"] = singleWorkspaceUsers;

          return singleWorkspace;
        } else {
          console.error("Could not find workspace users");
        }
      });
      const workspacesWithMembers = (await Promise.all(userWorkspacesPromises)).filter(
        (singleWorkspaceWithMembers) => singleWorkspaceWithMembers !== undefined
      );
      return workspacesWithMembers;
    }
  };

  return useQuery({
    queryKey: ["userWorkspaces"],
    queryFn: getWorkspacesWithNumberOfMembers,
    enabled: !!userId,
  });
};
