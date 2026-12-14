"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Shield,
  Download,
  Key,
  Webhook,
  Upload,
  Trash2,
  UserCheck,
  Search,
  MailPlus,
  Users,
  RefreshCw,
  UserMinus,
  Lock,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { useWorkspacePermissions } from "@/hooks/useWorkspacePermissions";
import {
  getMembershipsForWorkspace,
  listWorkspaceProfiles,
} from "@/lib/supabase/data";
import {
  inviteWorkspaceMember,
  listWorkspaceInvitations,
  manageWorkspaceMemberRole,
  removeWorkspaceMember,
  resendWorkspaceInvitation,
  revokeWorkspaceInvitation,
  InvitationScopeType,
} from "@/lib/supabase/invitesAndNotifications";
import {
  canChangeMemberRole,
  canInviteRole,
  canManageMember,
  normalizeWorkspaceRole,
  roleBadgeClasses,
  roleDisplayLabel,
  WorkspaceRole,
} from "@/lib/permissions/rbac";
import {
  assignCustomRole,
  createCustomRole,
  createPersonalToken,
  createWebhook,
  flushWebhookDeliveries,
  listAudit,
  listPersonalTokens,
  listWebhookDeliveries,
  listWebhooks,
  listWorkspaceTasks,
  revokePersonalToken,
} from "@/lib/supabase/suite";
import {
  deleteCustomRole,
  deleteGuestPermission,
  GuestPermissionRecord,
  listCustomRolesV2,
  listGuestPermissions,
  listTeamsWithMembers,
  listWorkspaceSpaces,
  PERMISSION_KEYS,
  updateCustomRolePermissions,
  upsertGuestPermission,
} from "@/lib/supabase/phase5";
import { HubFrame, PrimaryButton, fieldClass } from "@/features/suite/HubFrame";
import {
  formatActionLabel,
  formatEnumLabel,
  formatStatusLabel,
} from "@/lib/formatLabels";

type PeopleTab = "members" | "invitations" | "teams" | "governance";

export default function PeoplePage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const permissions = useWorkspacePermissions(workspaceId);
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<PeopleTab>("members");
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("employee");
  const [scopeType, setScopeType] = useState<InvitationScopeType>("workspace");
  const [scopeId, setScopeId] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [customName, setCustomName] = useState("");
  const [tokenLabel, setTokenLabel] = useState("Personal MCP Token");
  const [shownToken, setShownToken] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [auditFilter, setAuditFilter] = useState("");
  const [guestUserId, setGuestUserId] = useState("");
  const [guestEntityType, setGuestEntityType] =
    useState<GuestPermissionRecord["entityType"]>("space");
  const [guestEntityId, setGuestEntityId] = useState("");
  const [guestLevel, setGuestLevel] =
    useState<GuestPermissionRecord["permissionLevel"]>("view");
  const [error, setError] = useState("");

  const people = useQuery({
    queryKey: ["peopleProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const members = useQuery({
    queryKey: ["memberships", workspaceId],
    queryFn: () => getMembershipsForWorkspace(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const pendingInvitations = useQuery({
    queryKey: ["workspaceInvitations", workspaceId],
    queryFn: () => listWorkspaceInvitations(workspaceId),
    enabled: Boolean(workspaceId) && permissions.isOwnerOrAdmin,
  });
  const teams = useQuery({
    queryKey: ["teamsV2", workspaceId],
    queryFn: () => listTeamsWithMembers(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const roles = useQuery({
    queryKey: ["customRolesV2", workspaceId],
    queryFn: () => listCustomRolesV2(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const guestPerms = useQuery({
    queryKey: ["guestPermissions", workspaceId],
    queryFn: () => listGuestPermissions(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const spaces = useQuery({
    queryKey: ["peopleSpaces", workspaceId],
    queryFn: () => listWorkspaceSpaces(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const audit = useQuery({
    queryKey: ["audit", workspaceId],
    queryFn: () => listAudit(workspaceId),
    enabled: Boolean(workspaceId) && permissions.isOwnerOrAdmin,
  });
  const tokens = useQuery({ queryKey: ["tokens"], queryFn: listPersonalTokens });
  const hooks = useQuery({
    queryKey: ["webhooks", workspaceId],
    queryFn: () => listWebhooks(workspaceId),
    enabled: Boolean(workspaceId) && permissions.isOwnerOrAdmin,
  });
  const deliveries = useQuery({
    queryKey: ["deliveries", (hooks.data ?? []).map((hook) => hook.id).join(",")],
    queryFn: () => listWebhookDeliveries((hooks.data ?? []).map((hook) => hook.id)),
    enabled: Boolean(hooks.data) && permissions.isOwnerOrAdmin,
  });

  const canInviteAny = permissions.can("members.invite_employee");
  const canInviteAdmin = permissions.can("members.invite_admin");

  const profileById = useMemo(
    () => new Map((people.data ?? []).map((person) => [person.id, person])),
    [people.data]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = members.data ?? [];
    if (!q) return list;
    return list.filter((member) => {
      const profile = profileById.get(member.userId);
      const fullName = (profile?.signUpFullName || member.userFullName || "").toLowerCase();
      const emailAddr = (profile?.signUpEmail || member.userEmail || "").toLowerCase();
      const label = roleDisplayLabel(member.role).toLowerCase();
      return fullName.includes(q) || emailAddr.includes(q) || label.includes(q);
    });
  }, [memberSearch, members.data, profileById]);

  const filteredAudit = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    const list = audit.data ?? [];
    if (!q) return list;
    return list.filter(
      (row) => row.action.toLowerCase().includes(q) || row.detail.toLowerCase().includes(q)
    );
  }, [audit.data, auditFilter]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["memberships", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["peopleProfiles", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["workspaceInvitations", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["audit", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["customRolesV2", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["guestPermissions", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["webhooks", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["users", workspaceId] }),
    ]);
  };

  const run = async (work: () => Promise<void>, successMessage?: string) => {
    setError("");
    try {
      await work();
      await refresh();
      if (successMessage) toast.success(successMessage);
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Could not complete action.";
      setError(msg);
      toast.error(msg);
    }
  };

  const downloadCsv = (filename: string, lines: string[]) => {
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportTasks = async () => {
    const all = await listWorkspaceTasks(workspaceId);
    const lines = [
      "name,status,priority,list,type",
      ...all.map((t) =>
        [t.name, t.status, t.priority, t.listName, t.taskType]
          .map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`)
          .join(",")
      ),
    ];
    downloadCsv("tasks.csv", lines);
  };

  const exportAuditCsv = () => {
    const lines = [
      "action,detail,created_at",
      ...filteredAudit.map((row) =>
        [row.action, row.detail, row.createdAt]
          .map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`)
          .join(",")
      ),
    ];
    downloadCsv("audit-log.csv", lines);
  };

  return (
    <HubFrame
      title="People & Access Control"
      subtitle="Manage workspace members, role hierarchy (Owner, Admin, Employee), pending invitations, teams, and security governance."
      error={error}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="people-my-role"
            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${permissions.roleBadgeClass}`}
          >
            Your Role: {permissions.roleLabel}
          </span>
          {permissions.can("import.run") ? (
            <Link
              href={`/${workspaceId}/import`}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text hover:bg-cu-hover"
            >
              <Upload className="h-3.5 w-3.5" /> Import ClickUp
            </Link>
          ) : null}
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text hover:bg-cu-hover"
            onClick={() => void exportTasks()}
          >
            <Download className="h-3.5 w-3.5" /> Export Tasks CSV
          </button>
        </div>
      }
    >
      {/* Tab Navigation */}
      <div className="mb-5 flex flex-wrap items-center gap-1.5 border-b border-cu-border pb-3">
        {(
          [
            { id: "members", label: `Active Members (${(members.data ?? []).length})` },
            {
              id: "invitations",
              label: `Pending Invitations (${(pendingInvitations.data ?? []).length})`,
              hidden: !permissions.isOwnerOrAdmin,
            },
            { id: "teams", label: `Teams (${(teams.data ?? []).length})` },
            {
              id: "governance",
              label: "Governance & API",
              hidden: !permissions.isOwnerOrAdmin,
            },
          ] as { id: PeopleTab; label: string; hidden?: boolean }[]
        )
          .filter((tabItem) => !tabItem.hidden)
          .map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              data-testid={`people-tab-${tabItem.id}`}
              onClick={() => setActiveTab(tabItem.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === tabItem.id
                  ? "bg-cu-accent text-white shadow-sm"
                  : "bg-cu-surface text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
            >
              {tabItem.label}
            </button>
          ))}
      </div>

      {/* Invite Banner / Form */}
      {activeTab === "members" || activeTab === "invitations" ? (
        canInviteAny ? (
          <form
            data-testid="people-invite-form"
            className="mb-5 rounded-xl border border-cu-border bg-cu-surface p-4 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!canInviteRole(permissions.role, inviteRole)) {
                setError("You do not have permission to invite that role.");
                return;
              }
              void run(
                async () => {
                  const res = await inviteWorkspaceMember({
                    workspaceId,
                    email,
                    role: inviteRole,
                    scopeType,
                    scopeId: scopeType === "workspace" ? null : scopeId || null,
                  });
                  setEmail("");
                  setScopeType("workspace");
                  setScopeId("");
                  toast.success(
                    res.inviteeRegistered
                      ? `Live invitation notification sent to ${res.email} as ${roleDisplayLabel(res.role)}`
                      : `Pending invitation saved for ${res.email} (appears automatically when they sign up)`
                  );
                }
              );
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
                <MailPlus className="h-3.5 w-3.5 text-cu-accent-text" />
                Invite Member by Email
              </h2>
              <span className="text-[11px] text-cu-text-muted">
                {canInviteAdmin
                  ? "Owner access: invite Admins or Employees to the workspace or a specific Space."
                  : "Admin access: invite Employees to collaborate in this workspace."}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                data-testid="people-invite-email"
                className={`${fieldClass} min-w-[220px] flex-1`}
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="teammate@company.com"
                aria-label="Invite email"
              />
              <select
                data-testid="people-invite-role"
                className={fieldClass}
                value={canInviteRole(permissions.role, inviteRole) ? inviteRole : "employee"}
                onChange={(event) => setInviteRole(event.target.value as WorkspaceRole)}
                aria-label="Invite role"
              >
                {canInviteAdmin ? <option value="admin">Admin</option> : null}
                <option value="employee">Employee</option>
                <option value="guest">Guest</option>
              </select>
              <select
                data-testid="people-invite-scope-type"
                className={fieldClass}
                value={scopeType}
                onChange={(event) => {
                  setScopeType(event.target.value as InvitationScopeType);
                  setScopeId("");
                }}
                aria-label="Access scope"
              >
                <option value="workspace">Full Workspace</option>
                <option value="space">Specific Space</option>
              </select>
              {scopeType === "space" ? (
                <select
                  className={fieldClass}
                  value={scopeId}
                  onChange={(event) => setScopeId(event.target.value)}
                  aria-label="Select Space"
                  required
                >
                  <option value="">Choose Space…</option>
                  {(spaces.data ?? []).map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <PrimaryButton type="submit" data-testid="people-invite-submit">
                Send Invite
              </PrimaryButton>
            </div>
          </form>
        ) : (
          <div
            data-testid="people-employee-notice"
            className="mb-5 flex items-center gap-2.5 rounded-xl border border-cu-border bg-cu-surface px-4 py-3 text-xs text-cu-text-secondary"
          >
            <Lock className="h-4 w-4 shrink-0 text-cu-text-muted" />
            <span>
              You are viewing the workspace directory as{" "}
              <strong className="text-cu-text">{permissions.roleLabel}</strong>. Inviting members and managing roles is restricted to Workspace Owners and Admins.
            </span>
          </div>
        )
      ) : null}

      {/* TAB 1: Active Members */}
      {activeTab === "members" ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
              Workspace Directory
            </h2>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-cu-text-muted" />
              <input
                className={`${fieldClass} h-8 w-56 pl-8`}
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Search members…"
                aria-label="Search members"
              />
            </div>
          </div>

          <ul
            data-testid="people-members-list"
            className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface"
          >
            {filteredMembers.map((member) => {
              const profile = profileById.get(member.userId);
              const displayName =
                profile?.signUpFullName || member.userFullName || "Workspace Member";
              const displayEmail = profile?.signUpEmail || member.userEmail || "";
              const targetRole = normalizeWorkspaceRole(member.role);
              const isSelf = member.userId === userId;
              const canManageTarget =
                !isSelf && canManageMember(permissions.role, targetRole);
              const canChangeToAdmin =
                !isSelf && canChangeMemberRole(permissions.role, targetRole, "admin");
              const canChangeToEmployee =
                !isSelf && canChangeMemberRole(permissions.role, targetRole, "employee");

              return (
                <li
                  key={member.id}
                  data-testid={`member-row-${member.userId}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cu-accent-soft text-xs font-bold text-cu-accent-text">
                      {displayName.trim().charAt(0).toUpperCase() || "M"}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-cu-text">
                          {displayName}
                        </span>
                        {isSelf ? (
                          <span className="rounded bg-cu-hover px-1.5 py-0.5 text-[10px] font-medium text-cu-text-muted">
                            You
                          </span>
                        ) : null}
                        <span
                          data-testid={`member-role-badge-${member.userId}`}
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${roleBadgeClasses(targetRole)}`}
                        >
                          {roleDisplayLabel(targetRole)}
                        </span>
                      </div>
                      {displayEmail ? (
                        <p className="truncate text-[11px] text-cu-text-muted">{displayEmail}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canManageTarget ? (
                      <>
                        <select
                          data-testid={`member-role-select-${member.userId}`}
                          className={`${fieldClass} h-7`}
                          aria-label={`Change role for ${displayName}`}
                          value={targetRole}
                          onChange={(event) => {
                            const nextRole = event.target.value as WorkspaceRole;
                            void run(
                              () => manageWorkspaceMemberRole(workspaceId, member.userId, nextRole),
                              `Updated ${displayName} to ${roleDisplayLabel(nextRole)}`
                            );
                          }}
                        >
                          {canChangeToAdmin || targetRole === "admin" ? (
                            <option value="admin" disabled={!canChangeToAdmin}>
                              Admin
                            </option>
                          ) : null}
                          <option value="employee" disabled={!canChangeToEmployee}>
                            Employee
                          </option>
                          <option value="guest">Guest</option>
                        </select>
                        <button
                          type="button"
                          data-testid={`member-remove-${member.userId}`}
                          onClick={() => {
                            void run(
                              () => removeWorkspaceMember(workspaceId, member.userId),
                              `Removed ${displayName} from workspace`
                            );
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 text-[11px] font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </>
                    ) : targetRole === "owner" ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-cu-page px-2 py-1 text-[11px] text-cu-text-muted">
                        <Shield className="h-3 w-3 text-amber-500" />
                        Protected Owner
                      </span>
                    ) : null}

                    {permissions.isOwnerOrAdmin && (roles.data ?? []).length > 0 && targetRole !== "owner" ? (
                      <select
                        className={`${fieldClass} h-7`}
                        aria-label={`Custom role for ${displayName}`}
                        defaultValue=""
                        onChange={(event) =>
                          void run(
                            () => assignCustomRole(member.id, event.target.value || null),
                            "Updated custom role"
                          )
                        }
                      >
                        <option value="">No custom role</option>
                        {(roles.data ?? []).map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* TAB 2: Pending Invitations */}
      {activeTab === "invitations" && permissions.isOwnerOrAdmin ? (
        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            Pending Invitations
          </h2>
          {(pendingInvitations.data ?? []).length === 0 ? (
            <div className="rounded-xl border border-cu-border bg-cu-surface p-6 text-center text-xs text-cu-text-muted">
              No pending invitations. Send an invite above to onboard teammates instantly.
            </div>
          ) : (
            <ul
              data-testid="people-pending-invitations"
              className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface"
            >
              {(pendingInvitations.data ?? []).map((inv) => {
                const canControlInvite = canInviteRole(permissions.role, inv.role);
                return (
                  <li
                    key={inv.id}
                    data-testid={`pending-invite-row-${inv.email}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-cu-text">{inv.email}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${roleBadgeClasses(inv.role)}`}
                        >
                          {roleDisplayLabel(inv.role)}
                        </span>
                        <span className="rounded bg-cu-hover px-1.5 py-0.5 text-[10px] text-cu-text-secondary capitalize">
                          {inv.scopeType}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-cu-text-muted">
                        Expires {new Date(inv.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                    {canControlInvite ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void run(
                              () => resendWorkspaceInvitation(inv.id),
                              `Resent notification to ${inv.email}`
                            )
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text-secondary hover:bg-cu-hover"
                        >
                          <RefreshCw className="h-3 w-3" /> Resend
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void run(
                              () => revokeWorkspaceInvitation(inv.id),
                              `Revoked invitation for ${inv.email}`
                            )
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 text-[11px] text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" /> Revoke
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {/* TAB 3: Teams Overview */}
      {activeTab === "teams" ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
              <Users className="h-3.5 w-3.5 text-cu-accent-text" />
              Workspace Teams
            </h2>
            <Link
              href={`/${workspaceId}/teams`}
              className="rounded-lg bg-cu-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-cu-accent-hover"
            >
              Open Teams Hub
            </Link>
          </div>
          {(teams.data ?? []).length === 0 ? (
            <div className="rounded-xl border border-cu-border bg-cu-surface p-6 text-center text-xs text-cu-text-muted">
              No teams created yet. Open the Teams Hub to organize departments and squads.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(teams.data ?? []).map((team) => (
                <Link
                  key={team.id}
                  href={`/${workspaceId}/teams/${team.id}`}
                  className="rounded-xl border border-cu-border bg-cu-surface p-4 transition-colors hover:border-cu-accent/40 hover:bg-cu-hover/40"
                >
                  <p className="text-sm font-semibold text-cu-text">{team.name}</p>
                  <p className="mt-1 text-xs text-cu-text-muted">
                    {team.memberIds.length} member{team.memberIds.length === 1 ? "" : "s"}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 4: Governance, Custom Roles, Audit Log, API & Webhooks (Owner / Admin) */}
      {activeTab === "governance" && permissions.isOwnerOrAdmin ? (
        <div className="space-y-6">
          <section
            className="rounded-xl border border-cu-border bg-cu-surface p-4"
            data-testid="custom-roles-matrix"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
                <Shield className="h-3.5 w-3.5 text-cu-accent-text" /> Custom Roles &amp; Granular Permission Matrix
              </h2>
              <div className="flex items-center gap-2">
                <input
                  className={`${fieldClass} h-8`}
                  value={customName}
                  onChange={(event) => setCustomName(event.target.value)}
                  placeholder="New role (e.g. QA Lead)"
                  aria-label="Custom role"
                />
                <PrimaryButton
                  onClick={() =>
                    void run(async () => {
                      if (!customName.trim()) return;
                      await createCustomRole(workspaceId, customName.trim());
                      setCustomName("");
                    }, "Created custom role")
                  }
                >
                  Add custom role
                </PrimaryButton>
              </div>
            </div>
            {(roles.data ?? []).length === 0 ? (
              <p className="text-xs text-cu-text-muted">
                No custom roles created yet. Create a role to configure granular permissions.
              </p>
            ) : (
              <div className="space-y-3">
                {(roles.data ?? []).map((cr) => (
                  <div key={cr.id} className="rounded-lg border border-cu-border bg-cu-page p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-cu-text">{cr.name}</span>
                      <button
                        type="button"
                        className="rounded p-1 text-cu-text-muted hover:text-red-500"
                        aria-label={`Delete role ${cr.name}`}
                        onClick={() => void run(() => deleteCustomRole(cr.id), "Deleted custom role")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-3">
                      {PERMISSION_KEYS.map((perm) => (
                        <label
                          key={perm.key}
                          className="flex items-center gap-1.5 text-[11px] text-cu-text-secondary"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(cr.permissions[perm.key])}
                            onChange={(e) => {
                              const nextPerms = { ...cr.permissions, [perm.key]: e.target.checked };
                              void run(() => updateCustomRolePermissions(cr.id, nextPerms));
                            }}
                          />
                          {perm.label}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section
            className="rounded-xl border border-cu-border bg-cu-surface p-4"
            data-testid="guest-permissions-panel"
          >
            <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
              <UserCheck className="h-3.5 w-3.5 text-cu-accent-text" /> Item-Level Guest Permissions
            </h2>
            <div className="mb-3 flex flex-wrap gap-2">
              <select
                className={fieldClass}
                value={guestUserId}
                onChange={(e) => setGuestUserId(e.target.value)}
                aria-label="Guest user"
              >
                <option value="">Select member or guest…</option>
                {(members.data ?? []).map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {profileById.get(m.userId)?.signUpFullName ?? "Workspace Member"} ({roleDisplayLabel(m.role)})
                  </option>
                ))}
              </select>
              <select
                className={fieldClass}
                value={guestEntityType}
                onChange={(e) => {
                  setGuestEntityType(e.target.value as GuestPermissionRecord["entityType"]);
                  setGuestEntityId("");
                }}
                aria-label="Entity type"
              >
                <option value="space">Space</option>
                <option value="task">Task</option>
              </select>
              <select
                className={fieldClass}
                value={guestEntityId}
                onChange={(e) => setGuestEntityId(e.target.value)}
                aria-label="Target item"
              >
                <option value="">Select target…</option>
                {guestEntityType === "space"
                  ? (spaces.data ?? []).map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name}
                      </option>
                    ))
                  : (tasks.data ?? []).slice(0, 50).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
              </select>
              <select
                className={fieldClass}
                value={guestLevel}
                onChange={(e) => setGuestLevel(e.target.value as GuestPermissionRecord["permissionLevel"])}
                aria-label="Permission level"
              >
                <option value="view">View only</option>
                <option value="comment">Comment</option>
                <option value="edit">Edit</option>
                <option value="full">Full</option>
              </select>
              <PrimaryButton
                onClick={() =>
                  void run(async () => {
                    if (!guestUserId || !guestEntityId) return;
                    await upsertGuestPermission({
                      workspaceId,
                      userId: guestUserId,
                      entityType: guestEntityType,
                      entityId: guestEntityId,
                      permissionLevel: guestLevel,
                    });
                  }, "Saved guest permission")
                }
              >
                Grant Access
              </PrimaryButton>
            </div>
            {(guestPerms.data ?? []).length > 0 ? (
              <ul className="divide-y divide-cu-border text-xs">
                {(guestPerms.data ?? []).map((gp) => (
                  <li key={gp.id} className="flex items-center justify-between py-1.5">
                    <span>
                      <strong className="text-cu-text">
                        {profileById.get(gp.userId)?.signUpFullName ?? "Guest User"}
                      </strong>{" "}
                      → {formatEnumLabel(gp.entityType)} ({formatEnumLabel(gp.permissionLevel)})
                    </span>
                    <button
                      type="button"
                      className="text-rose-500 hover:underline"
                      onClick={() => void run(() => deleteGuestPermission(gp.id), "Revoked access")}
                    >
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
                Workspace Audit Log
              </h2>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-cu-text-muted" />
                  <input
                    className={`${fieldClass} h-8 pl-7`}
                    value={auditFilter}
                    onChange={(e) => setAuditFilter(e.target.value)}
                    placeholder="Filter actions…"
                    aria-label="Filter audit log"
                  />
                </div>
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text hover:bg-cu-hover"
                  onClick={exportAuditCsv}
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </button>
              </div>
            </div>
            {filteredAudit.length === 0 ? (
              <p className="text-xs text-cu-text-muted">No audit events match your filter.</p>
            ) : (
              <ul className="max-h-60 divide-y divide-cu-border overflow-y-auto text-xs">
                {filteredAudit.slice(0, 40).map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      <span className="rounded bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-cu-accent-text">
                        {formatActionLabel(row.action)}
                      </span>{" "}
                      <span className="text-cu-text-secondary">{row.detail}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-cu-text-muted">
                      {new Date(row.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
                <Key className="h-3.5 w-3.5 text-cu-accent-text" /> Personal API &amp; Local MCP Tokens
              </h2>
              <div className="flex flex-wrap gap-2">
                <input
                  className={`${fieldClass} flex-1`}
                  value={tokenLabel}
                  onChange={(event) => setTokenLabel(event.target.value)}
                  aria-label="Token label"
                />
                <PrimaryButton
                  onClick={() =>
                    void createPersonalToken(workspaceId, tokenLabel)
                      .then((token) => {
                        setShownToken(token);
                        return queryClient.invalidateQueries({ queryKey: ["tokens"] });
                      })
                      .catch((caught) =>
                        setError(caught instanceof Error ? caught.message : "Could not create token.")
                      )
                  }
                >
                  Create token
                </PrimaryButton>
              </div>
              {shownToken ? (
                <p className="mt-2 break-all rounded-lg border border-cu-accent/30 bg-cu-page p-2 font-mono text-[11px] text-cu-text">
                  Copy now (stored as SHA-256 hash only): {shownToken}
                </p>
              ) : null}
              <ul className="mt-3 divide-y divide-cu-border text-xs">
                {(tokens.data ?? []).map((token) => (
                  <li key={token.id} className="flex items-center justify-between py-1.5">
                    <span className="text-cu-text">
                      {token.label}{" "}
                      {token.revoked ? <em className="text-cu-text-muted">(revoked)</em> : null}
                    </span>
                    {!token.revoked ? (
                      <button
                        type="button"
                        className="text-rose-500 hover:underline"
                        onClick={() =>
                          void revokePersonalToken(token.id).then(() =>
                            queryClient.invalidateQueries({ queryKey: ["tokens"] })
                          )
                        }
                      >
                        Revoke
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
                <Webhook className="h-3.5 w-3.5 text-cu-accent-text" /> Webhooks (HTTPS + SSRF-Protected)
              </h2>
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    await createWebhook(workspaceId, webhookUrl, "task.created");
                    setWebhookUrl("");
                  }, "Saved webhook");
                }}
              >
                <input
                  className={`${fieldClass} min-w-[200px] flex-1`}
                  value={webhookUrl}
                  onChange={(event) => setWebhookUrl(event.target.value)}
                  placeholder="https://hooks.example.com/clickup"
                  aria-label="Webhook URL"
                />
                <PrimaryButton type="submit">Save</PrimaryButton>
                <button
                  type="button"
                  className="h-8 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text hover:bg-cu-hover"
                  onClick={() =>
                    void flushWebhookDeliveries(workspaceId)
                      .then(() => queryClient.invalidateQueries({ queryKey: ["deliveries"] }))
                      .catch((caught) =>
                        setError(caught instanceof Error ? caught.message : "Could not deliver.")
                      )
                  }
                >
                  Deliver
                </button>
              </form>
              <ul className="mt-3 divide-y divide-cu-border text-xs">
                {(hooks.data ?? []).map((hook) => (
                  <li key={hook.id} className="py-1.5 text-cu-text-secondary">
                    {hook.eventKind} · {hook.url}
                  </li>
                ))}
                {(deliveries.data ?? []).slice(0, 6).map((row) => (
                  <li key={row.id} className="flex items-center gap-2 py-1 text-[11px] text-cu-text-muted">
                    <span className="rounded-full bg-cu-hover px-1.5 py-0.5 text-[10px] font-semibold text-cu-text-secondary">
                      {formatStatusLabel(row.status)}
                    </span>
                    <span className="truncate">{row.detail}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      ) : null}
    </HubFrame>
  );
}
