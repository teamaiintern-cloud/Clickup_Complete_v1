"use client";

import { useEffect, useId } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import {
  canChangeMemberRole,
  canInviteRole,
  canManageMember,
  hasWorkspacePermission,
  isOwnerOrAdmin,
  normalizeWorkspaceRole,
  roleBadgeClasses,
  roleDisplayLabel,
  WorkspaceCapability,
  WorkspaceRole,
} from "@/lib/permissions/rbac";

export function useWorkspacePermissions(explicitWorkspaceId?: string) {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const channelInstanceId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const { userId, loading: userLoading } = useCurrentAuthUser();
  const workspaceId =
    explicitWorkspaceId ||
    (typeof params?.id === "string" && params.id) ||
    activeWorkspaceId ||
    "";

  const roleQuery = useQuery({
    queryKey: ["workspaceRole", workspaceId, userId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("workspace_members")
        .select("role, user_id, workspace_id")
        .eq("workspace_id", workspaceId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ? String(data.role) : null;
    },
    enabled: Boolean(workspaceId && userId),
    staleTime: 10_000,
  });

  useEffect(() => {
    if (!workspaceId || !userId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`member-role:${workspaceId}:${userId}:${channelInstanceId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "workspace_members",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          void queryClient.invalidateQueries({ queryKey: ["workspaceRole", workspaceId, userId] });
          void queryClient.invalidateQueries({ queryKey: ["workspaces", userId] });
          void queryClient.invalidateQueries({ queryKey: ["users", workspaceId] });
          if (
            payload.eventType === "DELETE" &&
            payload.old &&
            String((payload.old as Record<string, unknown>).workspace_id ?? "") === workspaceId
          ) {
            void (async () => {
              const { data: memberships } = await supabase
                .from("workspace_members")
                .select("workspace_id")
                .eq("user_id", userId)
                .order("joined_at", { ascending: true })
                .limit(1);
              const fallback = memberships?.[0]?.workspace_id;
              if (fallback) {
                await supabase.rpc("set_active_workspace", { p_workspace_id: fallback });
                router.replace(`/${String(fallback)}/home`);
              } else {
                router.replace("/");
              }
            })();
          }
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, userId, channelInstanceId, queryClient, router]);

  const loading = userLoading || roleQuery.isPending || roleQuery.isLoading || !userId || !workspaceId;
  const dbRole = roleQuery.data ?? null;
  const role: WorkspaceRole | null = dbRole ? normalizeWorkspaceRole(dbRole) : null;

  return {
    workspaceId,
    userId,
    loading,
    dbRole,
    role,
    roleLabel: role ? roleDisplayLabel(role) : "Employee",
    roleBadgeClass: role ? roleBadgeClasses(role) : roleBadgeClasses("employee"),
    isOwner: role === "owner",
    isAdmin: role === "admin",
    isEmployee: role === "employee",
    isGuest: role === "guest",
    isOwnerOrAdmin: isOwnerOrAdmin(role),
    can: (capability: WorkspaceCapability) => !loading && hasWorkspacePermission(role, capability),
    canInvite: (target: WorkspaceRole | string) => !loading && canInviteRole(role, target),
    canManage: (target: WorkspaceRole | string) => !loading && canManageMember(role, target),
    canChangeRole: (current: WorkspaceRole | string, next: WorkspaceRole | string) =>
      !loading && canChangeMemberRole(role, current, next),
  };
}
