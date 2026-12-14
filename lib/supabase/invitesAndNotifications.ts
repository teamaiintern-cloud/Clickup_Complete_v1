"use client";

import { createClient } from "@/lib/supabase/client";
import { normalizeWorkspaceRole, roleToDbRole, WorkspaceRole } from "@/lib/permissions/rbac";

export type InvitationScopeType = "workspace" | "space" | "folder" | "list";

export interface PendingInvitation {
  id: string;
  workspaceId: string;
  workspaceName: string;
  email: string;
  role: WorkspaceRole;
  dbRole: string;
  scopeType: InvitationScopeType;
  scopeId: string | null;
  scopeName: string;
  inviterId: string | null;
  inviterName: string;
  inviterEmail: string;
  status: string;
  createdAt: string;
  expiresAt: string;
}

export interface WorkspaceInvitationRow {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  dbRole: string;
  scopeType: InvitationScopeType;
  scopeId: string | null;
  status: string;
  createdAt: string;
  expiresAt: string;
}

export interface UserNotificationItem {
  id: string;
  recipientId: string;
  actorId: string | null;
  workspaceId: string | null;
  invitationId: string | null;
  kind:
    | "workspace_invite"
    | "invite_accepted"
    | "invite_declined"
    | "task_assigned"
    | "meeting_invite"
    | "role_changed"
    | "member_removed"
    | "chat_mention"
    | "team_added";
  title: string;
  body: string;
  href: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
}

export interface WorkspaceMembershipSummary {
  workspaceId: string;
  role: WorkspaceRole;
  dbRole: string;
  joinedAt: string;
}

export async function listMyPendingInvitations(): Promise<PendingInvitation[]> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("list_my_pending_invitations");
  if (error) throw new Error(error.message);
  const items = Array.isArray(data) ? data : [];
  return items.map((row: Record<string, unknown>) => ({
    id: String(row.id ?? ""),
    workspaceId: String(row.workspace_id ?? ""),
    workspaceName: String(row.workspace_name ?? "Workspace"),
    email: String(row.email ?? ""),
    role: normalizeWorkspaceRole(row.role),
    dbRole: String(row.role ?? "MEMBER"),
    scopeType: (String(row.scope_type ?? "workspace") as InvitationScopeType) || "workspace",
    scopeId: row.scope_id ? String(row.scope_id) : null,
    scopeName: String(row.scope_name ?? ""),
    inviterId: row.inviter_id ? String(row.inviter_id) : null,
    inviterName: String(row.inviter_name ?? "Workspace Admin"),
    inviterEmail: String(row.inviter_email ?? ""),
    status: String(row.status ?? "PENDING"),
    createdAt: String(row.created_at ?? ""),
    expiresAt: String(row.expires_at ?? ""),
  }));
}

export async function listWorkspaceInvitations(workspaceId: string): Promise<WorkspaceInvitationRow[]> {
  if (!workspaceId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("invitations")
    .select("id, workspace_id, email, role, scope_type, scope_id, status, created_at, expires_at")
    .eq("workspace_id", workspaceId)
    .eq("status", "PENDING")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    email: String(row.email),
    role: normalizeWorkspaceRole(row.role),
    dbRole: String(row.role),
    scopeType: (String(row.scope_type ?? "workspace") as InvitationScopeType) || "workspace",
    scopeId: row.scope_id ? String(row.scope_id) : null,
    status: String(row.status),
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
  }));
}

export async function inviteWorkspaceMember(input: {
  workspaceId: string;
  email: string;
  role: WorkspaceRole | string;
  scopeType?: InvitationScopeType;
  scopeId?: string | null;
}) {
  const supabase = createClient();
  const dbRole = roleToDbRole(input.role);
  const { data, error } = await supabase.rpc("invite_workspace_member", {
    p_workspace_id: input.workspaceId,
    p_email: input.email.trim().toLowerCase(),
    p_role: dbRole,
    p_scope_type: input.scopeType ?? "workspace",
    p_scope_id: input.scopeId ?? null,
  });
  if (error) throw new Error(error.message);
  const result = (data ?? {}) as Record<string, unknown>;

  // Best-effort outbound email notification — never fails the in-app invitation when SMTP is unset.
  if (typeof window !== "undefined") {
    void fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: String(result.email ?? input.email.trim().toLowerCase()),
        workspaceName: String(result.workspace_name ?? "Workspace"),
        workspaceId: input.workspaceId,
      }),
    }).catch(() => {
      // SMTP is optional; in-app notification is authoritative.
    });
  }

  return {
    id: String(result.id ?? ""),
    workspaceId: String(result.workspace_id ?? input.workspaceId),
    workspaceName: String(result.workspace_name ?? "Workspace"),
    email: String(result.email ?? input.email),
    role: normalizeWorkspaceRole(result.role ?? dbRole),
    scopeType: String(result.scope_type ?? "workspace") as InvitationScopeType,
    scopeName: String(result.scope_name ?? ""),
    inviteeRegistered: Boolean(result.invitee_registered),
  };
}

export async function respondWorkspaceInvitation(invitationId: string, action: "accept" | "decline") {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("respond_workspace_invitation", {
    p_invitation_id: invitationId,
    p_action: action,
  });
  if (error) throw new Error(error.message);
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    status: String(row.status ?? ""),
    workspaceId: String(row.workspace_id ?? ""),
    workspaceName: String(row.workspace_name ?? "Workspace"),
    role: normalizeWorkspaceRole(row.role),
  };
}

export async function revokeWorkspaceInvitation(invitationId: string) {
  const supabase = createClient();
  const { error } = await supabase.rpc("revoke_workspace_invitation", {
    p_invitation_id: invitationId,
  });
  if (error) throw new Error(error.message);
}

export async function resendWorkspaceInvitation(invitationId: string) {
  const supabase = createClient();
  const { error } = await supabase.rpc("resend_workspace_invitation", {
    p_invitation_id: invitationId,
  });
  if (error) throw new Error(error.message);
}

export async function manageWorkspaceMemberRole(
  workspaceId: string,
  targetUserId: string,
  nextRole: WorkspaceRole | string
) {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("manage_workspace_member_role", {
    p_workspace_id: workspaceId,
    p_target_user_id: targetUserId,
    p_new_role: roleToDbRole(nextRole),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function removeWorkspaceMember(workspaceId: string, targetUserId: string) {
  const supabase = createClient();
  const { error } = await supabase.rpc("remove_workspace_member", {
    p_workspace_id: workspaceId,
    p_target_user_id: targetUserId,
  });
  if (error) throw new Error(error.message);
}

export async function listMyWorkspaceMemberships(userId: string): Promise<WorkspaceMembershipSummary[]> {
  if (!userId) return [];
  const supabase = createClient();
  const { data, error } = await supabase
    .from("workspace_members")
    .select("workspace_id, role, joined_at")
    .eq("user_id", userId)
    .order("joined_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    workspaceId: String(row.workspace_id),
    role: normalizeWorkspaceRole(row.role),
    dbRole: String(row.role),
    joinedAt: String(row.joined_at ?? ""),
  }));
}

export async function listUserNotifications(limit = 30): Promise<UserNotificationItem[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("user_notifications")
    .select("id, recipient_id, actor_id, workspace_id, invitation_id, kind, title, body, href, metadata, is_read, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: String(row.id),
    recipientId: String(row.recipient_id),
    actorId: row.actor_id ? String(row.actor_id) : null,
    workspaceId: row.workspace_id ? String(row.workspace_id) : null,
    invitationId: row.invitation_id ? String(row.invitation_id) : null,
    kind: String(row.kind) as UserNotificationItem["kind"],
    title: String(row.title ?? ""),
    body: String(row.body ?? ""),
    href: String(row.href ?? ""),
    metadata: (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>,
    isRead: Boolean(row.is_read),
    createdAt: String(row.created_at ?? ""),
  }));
}

export async function markUserNotificationRead(notificationId: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("user_notifications")
    .update({ is_read: true })
    .eq("id", notificationId);
  if (error) throw new Error(error.message);
}

export async function markAllUserNotificationsRead(userId: string) {
  if (!userId) return;
  const supabase = createClient();
  const { error } = await supabase
    .from("user_notifications")
    .update({ is_read: true })
    .eq("recipient_id", userId)
    .eq("is_read", false);
  if (error) throw new Error(error.message);
}

export async function notifyWorkspaceMember(input: {
  workspaceId: string;
  recipientId: string;
  kind: "task_assigned" | "meeting_invite" | "chat_mention" | "team_added";
  title: string;
  body?: string;
  href?: string;
  metadata?: Record<string, unknown>;
}) {
  if (!input.workspaceId || !input.recipientId) return;
  const supabase = createClient();
  await supabase.rpc("notify_workspace_member", {
    p_workspace_id: input.workspaceId,
    p_recipient_id: input.recipientId,
    p_kind: input.kind,
    p_title: input.title,
    p_body: input.body ?? "",
    p_href: input.href ?? "",
    p_metadata: input.metadata ?? {},
  });
}
