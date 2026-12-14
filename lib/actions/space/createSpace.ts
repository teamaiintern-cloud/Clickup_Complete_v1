import { createNewSpace } from "@/lib/supabase/data";
import type { NewDefaultSpace } from "@/types/domain";

export const createSpace = async (
  formData: NewDefaultSpace,
  workspaceId: string
): Promise<{ id: string }> => createNewSpace(formData, workspaceId);
