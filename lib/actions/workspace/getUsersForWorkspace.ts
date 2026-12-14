import { getWorkspaceProfiles } from "@/lib/supabase/data";
import type { User } from "@/types/domain";

export const getUsersForWorkspace = async (
  workspaceId: string
): Promise<User[]> => getWorkspaceProfiles(workspaceId);
