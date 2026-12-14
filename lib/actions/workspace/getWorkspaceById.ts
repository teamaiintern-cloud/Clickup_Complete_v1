import { getWorkspace } from "@/lib/supabase/data";
import type { Workspace } from "@/types/domain";

export const getWorkspaceById = async (
  workspaceId: Workspace["id"]
): Promise<Workspace | undefined> => getWorkspace(workspaceId);
