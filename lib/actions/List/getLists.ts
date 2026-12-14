import { getLists as loadLists } from "@/lib/supabase/data";
import type { List, Space, Workspace } from "@/types/domain";

export const getLists = async (
  workspaceId: Workspace["id"],
  spaceId: Space["id"]
): Promise<List[]> => loadLists(workspaceId, spaceId);
