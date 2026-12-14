import {
  canChangeMemberRole,
  canInviteRole,
  canManageMember,
  hasWorkspacePermission,
  isOwnerOrAdmin,
  isProtectedViewLocked,
  normalizeWorkspaceRole,
  roleDisplayLabel,
  roleToDbRole,
} from "@/lib/permissions/rbac";

describe("3-Tier Multi-User RBAC Permission Matrix (Owner > Admin > Employee)", () => {
  it("normalizes DB and UI roles consistently without raw enum leakage", () => {
    expect(normalizeWorkspaceRole("OWNER")).toBe("owner");
    expect(normalizeWorkspaceRole("ADMIN")).toBe("admin");
    expect(normalizeWorkspaceRole("MEMBER")).toBe("employee");
    expect(normalizeWorkspaceRole("employee")).toBe("employee");
    expect(normalizeWorkspaceRole("GUEST")).toBe("guest");

    expect(roleToDbRole("owner")).toBe("OWNER");
    expect(roleToDbRole("admin")).toBe("ADMIN");
    expect(roleToDbRole("employee")).toBe("MEMBER");
    expect(roleToDbRole("guest")).toBe("GUEST");

    expect(roleDisplayLabel("OWNER")).toBe("Owner");
    expect(roleDisplayLabel("ADMIN")).toBe("Admin");
    expect(roleDisplayLabel("MEMBER")).toBe("Employee");
    expect(roleDisplayLabel("GUEST")).toBe("Guest");
  });

  it("grants Workspace Owner full control including destructive workspace and admin controls", () => {
    expect(isOwnerOrAdmin("owner")).toBe(true);
    expect(hasWorkspacePermission("owner", "workspace.delete")).toBe(true);
    expect(hasWorkspacePermission("owner", "workspace.billing")).toBe(true);
    expect(hasWorkspacePermission("owner", "members.invite_admin")).toBe(true);
    expect(hasWorkspacePermission("owner", "members.manage_admins")).toBe(true);
    expect(hasWorkspacePermission("owner", "automations.manage")).toBe(true);
    expect(hasWorkspacePermission("owner", "teams.manage")).toBe(true);
    expect(hasWorkspacePermission("owner", "containers.delete")).toBe(true);
  });

  it("restricts Admin from deleting workspaces, billing, or touching Owners/other Admins", () => {
    expect(isOwnerOrAdmin("admin")).toBe(true);
    expect(hasWorkspacePermission("admin", "workspace.delete")).toBe(false);
    expect(hasWorkspacePermission("admin", "workspace.billing")).toBe(false);
    expect(hasWorkspacePermission("admin", "workspace.transfer_ownership")).toBe(false);
    expect(hasWorkspacePermission("admin", "members.invite_admin")).toBe(false);
    expect(hasWorkspacePermission("admin", "members.invite_employee")).toBe(true);
    expect(hasWorkspacePermission("admin", "automations.manage")).toBe(true);
    expect(hasWorkspacePermission("admin", "teams.manage")).toBe(true);

    // Invitation & member hierarchy rules
    expect(canInviteRole("owner", "admin")).toBe(true);
    expect(canInviteRole("owner", "employee")).toBe(true);
    expect(canInviteRole("owner", "owner")).toBe(false);
    expect(canInviteRole("admin", "employee")).toBe(true);
    expect(canInviteRole("admin", "admin")).toBe(false);
    expect(canInviteRole("admin", "owner")).toBe(false);

    // Admin CANNOT manage or demote Owner or other Admins
    expect(canManageMember("admin", "owner")).toBe(false);
    expect(canManageMember("admin", "admin")).toBe(false);
    expect(canManageMember("admin", "employee")).toBe(true);
    expect(canChangeMemberRole("admin", "employee", "admin")).toBe(false);
    expect(canChangeMemberRole("admin", "owner", "employee")).toBe(false);

    // Owner CAN promote Employee -> Admin and demote Admin -> Employee
    expect(canManageMember("owner", "admin")).toBe(true);
    expect(canManageMember("owner", "employee")).toBe(true);
    expect(canChangeMemberRole("owner", "employee", "admin")).toBe(true);
    expect(canChangeMemberRole("owner", "admin", "employee")).toBe(true);
    expect(canChangeMemberRole("owner", "admin", "owner")).toBe(false);
  });

  it("allows Employee full day-to-day task/collaboration work while blocking admin/destructive actions", () => {
    expect(isOwnerOrAdmin("employee")).toBe(false);
    expect(hasWorkspacePermission("employee", "tasks.create")).toBe(true);
    expect(hasWorkspacePermission("employee", "tasks.edit")).toBe(true);
    expect(hasWorkspacePermission("employee", "docs_whiteboards.collaborate")).toBe(true);
    expect(hasWorkspacePermission("employee", "chat.participate")).toBe(true);
    expect(hasWorkspacePermission("employee", "meetings.participate")).toBe(true);
    expect(hasWorkspacePermission("employee", "ai.run")).toBe(true);
    expect(hasWorkspacePermission("employee", "automations.view")).toBe(true);

    expect(hasWorkspacePermission("employee", "automations.manage")).toBe(false);
    expect(hasWorkspacePermission("employee", "members.invite_employee")).toBe(false);
    expect(hasWorkspacePermission("employee", "teams.manage")).toBe(false);
    expect(hasWorkspacePermission("employee", "containers.delete")).toBe(false);
    expect(hasWorkspacePermission("employee", "containers.privacy")).toBe(false);
    expect(hasWorkspacePermission("employee", "tasks.bulk_delete")).toBe(false);
    expect(hasWorkspacePermission("employee", "workspace.delete")).toBe(false);
    expect(canInviteRole("employee", "employee")).toBe(false);
    expect(canManageMember("employee", "employee")).toBe(false);
  });

  it("fails closed on protected views during reload/hydration and locks for non-creator Employees", () => {
    // Loading or unhydrated user/role must ALWAYS fail closed (locked)
    expect(isProtectedViewLocked({ visibility: "protected", loading: true, userId: "u1", role: "owner" })).toBe(true);
    expect(isProtectedViewLocked({ visibility: "protected", loading: false, userId: "", role: "employee" })).toBe(true);
    expect(isProtectedViewLocked({ visibility: "protected", loading: false, userId: "u1", role: null })).toBe(true);

    // Hydrated non-creator Employee is strictly locked on protected views
    expect(
      isProtectedViewLocked({
        visibility: "protected",
        createdBy: "owner-1",
        userId: "emp-1",
        role: "employee",
        loading: false,
      })
    ).toBe(true);

    // Owner, Admin, or view creator can configure protected views
    expect(
      isProtectedViewLocked({
        visibility: "protected",
        createdBy: "owner-1",
        userId: "admin-1",
        role: "admin",
        loading: false,
      })
    ).toBe(false);
    expect(
      isProtectedViewLocked({
        visibility: "protected",
        createdBy: "emp-1",
        userId: "emp-1",
        role: "employee",
        loading: false,
      })
    ).toBe(false);
  });
});
