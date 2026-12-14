export type WorkspaceRole = "owner" | "admin" | "employee" | "guest";
export type DbWorkspaceRole = "OWNER" | "ADMIN" | "MEMBER" | "GUEST";

export type WorkspaceCapability =
  | "workspace.settings.view"
  | "workspace.settings.edit"
  | "workspace.delete"
  | "workspace.billing"
  | "workspace.transfer_ownership"
  | "members.view"
  | "members.invite_admin"
  | "members.invite_employee"
  | "members.manage_admins"
  | "members.manage_employees"
  | "teams.view"
  | "teams.manage"
  | "containers.view"
  | "containers.create"
  | "containers.delete"
  | "containers.privacy"
  | "tasks.create"
  | "tasks.edit"
  | "tasks.bulk_delete"
  | "tasks.permanent_delete"
  | "views.configure_protected"
  | "views.lock_unlock"
  | "automations.view"
  | "automations.manage"
  | "docs_whiteboards.collaborate"
  | "workspace_assets.delete_shared"
  | "ai.run"
  | "skills.manage_workspace"
  | "skills.manage_personal"
  | "chat.participate"
  | "chat.moderate"
  | "chat.delete_channels"
  | "meetings.participate"
  | "meetings.delete_others"
  | "trash.manage"
  | "import.run"
  | "webhooks_api.manage";

const OWNER_CAPABILITIES: ReadonlySet<WorkspaceCapability> = new Set<WorkspaceCapability>([
  "workspace.settings.view",
  "workspace.settings.edit",
  "workspace.delete",
  "workspace.billing",
  "workspace.transfer_ownership",
  "members.view",
  "members.invite_admin",
  "members.invite_employee",
  "members.manage_admins",
  "members.manage_employees",
  "teams.view",
  "teams.manage",
  "containers.view",
  "containers.create",
  "containers.delete",
  "containers.privacy",
  "tasks.create",
  "tasks.edit",
  "tasks.bulk_delete",
  "tasks.permanent_delete",
  "views.configure_protected",
  "views.lock_unlock",
  "automations.view",
  "automations.manage",
  "docs_whiteboards.collaborate",
  "workspace_assets.delete_shared",
  "ai.run",
  "skills.manage_workspace",
  "skills.manage_personal",
  "chat.participate",
  "chat.moderate",
  "chat.delete_channels",
  "meetings.participate",
  "meetings.delete_others",
  "trash.manage",
  "import.run",
  "webhooks_api.manage",
]);

const ADMIN_CAPABILITIES: ReadonlySet<WorkspaceCapability> = new Set<WorkspaceCapability>([
  "workspace.settings.view",
  "workspace.settings.edit",
  "members.view",
  "members.invite_employee",
  "members.manage_employees",
  "teams.view",
  "teams.manage",
  "containers.view",
  "containers.create",
  "containers.delete",
  "containers.privacy",
  "tasks.create",
  "tasks.edit",
  "tasks.bulk_delete",
  "tasks.permanent_delete",
  "views.configure_protected",
  "views.lock_unlock",
  "automations.view",
  "automations.manage",
  "docs_whiteboards.collaborate",
  "workspace_assets.delete_shared",
  "ai.run",
  "skills.manage_workspace",
  "skills.manage_personal",
  "chat.participate",
  "chat.moderate",
  "chat.delete_channels",
  "meetings.participate",
  "meetings.delete_others",
  "trash.manage",
  "import.run",
  "webhooks_api.manage",
]);

const EMPLOYEE_CAPABILITIES: ReadonlySet<WorkspaceCapability> = new Set<WorkspaceCapability>([
  "workspace.settings.view",
  "members.view",
  "teams.view",
  "containers.view",
  "tasks.create",
  "tasks.edit",
  "automations.view",
  "docs_whiteboards.collaborate",
  "ai.run",
  "skills.manage_personal",
  "chat.participate",
  "meetings.participate",
]);

const GUEST_CAPABILITIES: ReadonlySet<WorkspaceCapability> = new Set<WorkspaceCapability>([
  "containers.view",
  "chat.participate",
]);

const ROLE_CAPABILITIES: Record<WorkspaceRole, ReadonlySet<WorkspaceCapability>> = {
  owner: OWNER_CAPABILITIES,
  admin: ADMIN_CAPABILITIES,
  employee: EMPLOYEE_CAPABILITIES,
  guest: GUEST_CAPABILITIES,
};

export function normalizeWorkspaceRole(raw: unknown): WorkspaceRole {
  const value = String(raw ?? "").trim().toLowerCase();
  if (value === "owner") return "owner";
  if (value === "admin") return "admin";
  if (value === "guest") return "guest";
  return "employee";
}

export function roleToDbRole(role: WorkspaceRole | string): DbWorkspaceRole {
  const normalized = normalizeWorkspaceRole(role);
  if (normalized === "owner") return "OWNER";
  if (normalized === "admin") return "ADMIN";
  if (normalized === "guest") return "GUEST";
  return "MEMBER";
}

export function roleDisplayLabel(role: WorkspaceRole | string): "Owner" | "Admin" | "Employee" | "Guest" {
  const normalized = normalizeWorkspaceRole(role);
  if (normalized === "owner") return "Owner";
  if (normalized === "admin") return "Admin";
  if (normalized === "guest") return "Guest";
  return "Employee";
}

export function roleBadgeClasses(role: WorkspaceRole | string): string {
  const normalized = normalizeWorkspaceRole(role);
  if (normalized === "owner") {
    return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300";
  }
  if (normalized === "admin") {
    return "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
  }
  if (normalized === "guest") {
    return "border-cu-border bg-cu-surface-muted text-cu-text-muted";
  }
  return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
}

export function hasWorkspacePermission(
  role: WorkspaceRole | string | null | undefined,
  capability: WorkspaceCapability
): boolean {
  if (!role) return false;
  return ROLE_CAPABILITIES[normalizeWorkspaceRole(role)].has(capability);
}

export function isOwnerOrAdmin(role: WorkspaceRole | string | null | undefined): boolean {
  if (!role) return false;
  const normalized = normalizeWorkspaceRole(role);
  return normalized === "owner" || normalized === "admin";
}

export function canInviteRole(
  actorRole: WorkspaceRole | string | null | undefined,
  targetRole: WorkspaceRole | string
): boolean {
  if (!actorRole) return false;
  const actor = normalizeWorkspaceRole(actorRole);
  const target = normalizeWorkspaceRole(targetRole);
  if (target === "owner") return false;
  if (actor === "owner") return target === "admin" || target === "employee" || target === "guest";
  if (actor === "admin") return target === "employee" || target === "guest";
  return false;
}

export function canManageMember(
  actorRole: WorkspaceRole | string | null | undefined,
  targetRole: WorkspaceRole | string
): boolean {
  if (!actorRole) return false;
  const actor = normalizeWorkspaceRole(actorRole);
  const target = normalizeWorkspaceRole(targetRole);
  if (target === "owner") return false;
  if (actor === "owner") return true;
  if (actor === "admin") return target === "employee" || target === "guest";
  return false;
}

export function canChangeMemberRole(
  actorRole: WorkspaceRole | string | null | undefined,
  targetCurrentRole: WorkspaceRole | string,
  nextRole: WorkspaceRole | string
): boolean {
  if (!actorRole) return false;
  const actor = normalizeWorkspaceRole(actorRole);
  const current = normalizeWorkspaceRole(targetCurrentRole);
  const next = normalizeWorkspaceRole(nextRole);
  if (current === "owner" || next === "owner") return false;
  if (actor === "owner") {
    return next === "admin" || next === "employee" || next === "guest";
  }
  if (actor === "admin") {
    return (current === "employee" || current === "guest") && (next === "employee" || next === "guest");
  }
  return false;
}

export function isProtectedViewLocked(params: {
  visibility?: string | null;
  createdBy?: string | null;
  userId?: string | null;
  role?: WorkspaceRole | string | null;
  loading?: boolean;
}): boolean {
  if (params.loading || !params.userId || !params.role) return true;
  if (params.visibility !== "protected") return false;
  if (isOwnerOrAdmin(params.role)) return false;
  return params.createdBy !== params.userId;
}

export function restrictedTooltip(capability: WorkspaceCapability): string {
  switch (capability) {
    case "workspace.delete":
    case "workspace.billing":
    case "workspace.transfer_ownership":
      return "Only the Workspace Owner can perform this action.";
    case "members.invite_admin":
    case "members.manage_admins":
      return "Only the Workspace Owner can invite or manage Admins.";
    case "members.invite_employee":
    case "members.manage_employees":
      return "Only Workspace Owners and Admins can manage members.";
    case "automations.manage":
      return "Only Workspace Owners and Admins can create, edit, toggle, or delete automations.";
    case "teams.manage":
      return "Only Workspace Owners and Admins can create or manage Teams.";
    case "containers.delete":
    case "containers.privacy":
      return "Only Workspace Owners and Admins can delete or change privacy of Spaces, Folders, and Lists.";
    default:
      return "You do not have permission for this action in this workspace.";
  }
}
