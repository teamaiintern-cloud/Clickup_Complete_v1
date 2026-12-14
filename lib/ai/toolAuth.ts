import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  hasWorkspacePermission,
  normalizeWorkspaceRole,
  restrictedTooltip,
  roleDisplayLabel,
  type WorkspaceCapability,
  type WorkspaceRole,
} from "@/lib/permissions/rbac";

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type AuthenticatedToolContext = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  userEmail: string;
  workspaceId: string;
  dbRole: string;
  role: WorkspaceRole;
  roleLabel: string;
};

/**
 * Verifies the caller's Supabase session cookies and active membership in
 * `workspaceId`, returning the authenticated Supabase client + canonical RBAC
 * role so every AI tool executes strictly under the caller's Postgres RLS.
 */
export async function authenticateToolRequest(
  workspaceId: string | undefined | null,
  requiredCapability?: WorkspaceCapability
): Promise<
  | { ok: true; ctx: AuthenticatedToolContext }
  | { ok: false; response: NextResponse }
> {
  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Sign in to run ClickUp Brain actions." },
        { status: 401 }
      ),
    };
  }

  const wsId = String(workspaceId ?? "").trim();
  if (!UUID_RE.test(wsId)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "A valid workspace ID is required." },
        { status: 400 }
      ),
    };
  }

  const { data: memberRow, error: memberError } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", wsId)
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (memberError || !memberRow) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "You do not have access to this workspace." },
        { status: 403 }
      ),
    };
  }

  const dbRole = String(memberRow.role ?? "MEMBER").toUpperCase();
  const role = normalizeWorkspaceRole(dbRole);
  const roleLabel = roleDisplayLabel(role);

  if (requiredCapability && !hasWorkspacePermission(role, requiredCapability)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_RBAC",
          role: roleLabel,
          error: restrictedTooltip(requiredCapability),
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    ctx: {
      supabase,
      userId: authData.user.id,
      userEmail: String(authData.user.email ?? ""),
      workspaceId: wsId,
      dbRole,
      role,
      roleLabel,
    },
  };
}

/**
 * Resolves a target List inside the workspace by optional listId, listName, or
 * spaceName — falling back cleanly to the first non-personal List so AI tools
 * always place new tasks in a real workspace List.
 */
export async function resolveWorkspaceList(
  supabase: Awaited<ReturnType<typeof createClient>>,
  workspaceId: string,
  hint?: { listId?: string; listName?: string; spaceName?: string }
): Promise<{ id: string; name: string; spaceId: string; spaceName: string } | null> {
  const { data: spaces } = await supabase
    .from("spaces")
    .select("id, name")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });

  const spaceRows = spaces ?? [];
  if (spaceRows.length === 0) return null;

  const spaceById = new Map(spaceRows.map((s) => [String(s.id), String(s.name ?? "Space")]));
  const spaceIds = spaceRows.map((s) => String(s.id));

  const { data: lists } = await supabase
    .from("lists")
    .select("id, name, space_id, is_personal")
    .in("space_id", spaceIds)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });

  const validLists = (lists ?? []).filter((l) => !l.is_personal);
  if (validLists.length === 0) return null;

  const format = (row: (typeof validLists)[number]) => ({
    id: String(row.id),
    name: String(row.name ?? "List"),
    spaceId: String(row.space_id),
    spaceName: spaceById.get(String(row.space_id)) ?? "Space",
  });

  if (hint?.listId && UUID_RE.test(hint.listId)) {
    const exact = validLists.find((l) => String(l.id) === hint.listId);
    if (exact) return format(exact);
  }
  if (hint?.listName) {
    const needle = hint.listName.trim().toLowerCase();
    const byName = validLists.find((l) => String(l.name ?? "").toLowerCase().includes(needle));
    if (byName) return format(byName);
  }
  if (hint?.spaceName) {
    const needle = hint.spaceName.trim().toLowerCase();
    const matchedSpace = spaceRows.find((s) => String(s.name ?? "").toLowerCase().includes(needle));
    if (matchedSpace) {
      const inSpace = validLists.find((l) => String(l.space_id) === String(matchedSpace.id));
      if (inSpace) return format(inSpace);
    }
  }
  return format(validLists[0]);
}
