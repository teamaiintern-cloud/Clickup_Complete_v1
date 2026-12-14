"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  MailPlus,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import {
  listMyPendingInvitations,
  listUserNotifications,
  markAllUserNotificationsRead,
  markUserNotificationRead,
  respondWorkspaceInvitation,
} from "@/lib/supabase/invitesAndNotifications";
import { roleBadgeClasses, roleDisplayLabel } from "@/lib/permissions/rbac";
import { friendlyErrorMessage } from "@/lib/supabase/auth";

export default function NotificationBell({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const channelInstanceId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { userId } = useCurrentAuthUser();
  const [open, setOpen] = useState(false);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const notificationsQuery = useQuery({
    queryKey: ["userNotifications", userId],
    queryFn: () => listUserNotifications(25),
    enabled: Boolean(userId),
    staleTime: 10_000,
  });

  const invitationsQuery = useQuery({
    queryKey: ["pendingInvitations", userId],
    queryFn: () => listMyPendingInvitations(),
    enabled: Boolean(userId),
    staleTime: 10_000,
  });

  useEffect(() => {
    if (!userId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`user-notifs:${userId}:${channelInstanceId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_notifications",
          filter: `recipient_id=eq.${userId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["userNotifications", userId] });
          void queryClient.invalidateQueries({ queryKey: ["pendingInvitations", userId] });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "invitations",
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["pendingInvitations", userId] });
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, channelInstanceId, queryClient]);

  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const notifications = notificationsQuery.data ?? [];
  const pendingInvitations = invitationsQuery.data ?? [];
  const unreadNotifCount = notifications.filter((item) => !item.isRead).length;
  const badgeCount = Math.max(unreadNotifCount, pendingInvitations.length);

  const handleInvitationAction = async (
    invitationId: string,
    action: "accept" | "decline"
  ) => {
    setBusyInviteId(invitationId);
    try {
      const result = await respondWorkspaceInvitation(invitationId, action);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pendingInvitations"] }),
        queryClient.invalidateQueries({ queryKey: ["userNotifications"] }),
        queryClient.invalidateQueries({ queryKey: ["userWorkspaces"] }),
        queryClient.invalidateQueries({ queryKey: ["workspaces"] }),
        queryClient.invalidateQueries({ queryKey: ["workspaceMemberships"] }),
      ]);
      if (action === "accept") {
        toast.success(`Joined ${result.workspaceName} as ${roleDisplayLabel(result.role)}`);
        setOpen(false);
        if (result.workspaceId) {
          const supabase = createClient();
          await supabase.rpc("set_active_workspace", {
            p_workspace_id: result.workspaceId,
          });
          localStorage.removeItem("spaceId");
          localStorage.removeItem("listId");
          router.push(`/${result.workspaceId}/home`);
        }
      } else {
        toast.info("Invitation declined.");
      }
    } catch (err) {
      toast.error(friendlyErrorMessage(err));
    } finally {
      setBusyInviteId(null);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        data-testid="notification-bell"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Notifications"
        aria-expanded={open}
        title="Notifications & Invitations"
        className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-cu-topbar-muted hover:bg-cu-topbar-pill-hover hover:text-cu-topbar-text transition-colors"
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {badgeCount > 0 ? (
          <span
            data-testid="notification-bell-badge"
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white shadow-sm"
          >
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          data-testid="notification-popover"
          className="absolute right-0 top-full z-50 mt-2 w-[360px] max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-cu-border bg-cu-elevated text-cu-text shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-cu-border px-3.5 py-2.5">
            <div>
              <h3 className="text-xs font-semibold text-cu-text">Notifications</h3>
              <p className="text-[11px] text-cu-text-muted">
                {pendingInvitations.length > 0
                  ? `${pendingInvitations.length} pending workspace invite${pendingInvitations.length === 1 ? "" : "s"}`
                  : `${unreadNotifCount} unread alert${unreadNotifCount === 1 ? "" : "s"}`}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadNotifCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!userId) return;
                    void markAllUserNotificationsRead(userId).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["userNotifications", userId] })
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark read
                </button>
              ) : null}
              {workspaceId ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    router.push(`/${workspaceId}/inbox`);
                  }}
                  className="rounded-md px-2 py-1 text-[11px] font-medium text-cu-accent-text hover:bg-cu-accent-soft"
                >
                  Inbox
                </button>
              ) : null}
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto custom-scrollbar divide-y divide-cu-border">
            {pendingInvitations.length > 0 ? (
              <div className="bg-cu-accent-soft/30 p-3 space-y-2.5">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-cu-accent-text">
                  <MailPlus className="h-3.5 w-3.5" />
                  Pending Workspace Invitations
                </p>
                {pendingInvitations.map((invite) => (
                  <div
                    key={invite.id}
                    data-testid="pending-invite-card"
                    className="rounded-lg border border-cu-border bg-cu-surface p-2.5 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-cu-text truncate">
                          {invite.workspaceName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-cu-text-secondary">
                          Invited by <span className="font-medium text-cu-text">{invite.inviterName}</span>
                          {invite.scopeName ? ` · ${invite.scopeName}` : ""}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${roleBadgeClasses(invite.role)}`}
                      >
                        {roleDisplayLabel(invite.role)}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="accept-invite-btn"
                        disabled={busyInviteId === invite.id}
                        onClick={() => void handleInvitationAction(invite.id, "accept")}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-cu-accent px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        data-testid="decline-invite-btn"
                        disabled={busyInviteId === invite.id}
                        onClick={() => void handleInvitationAction(invite.id, "decline")}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 py-1.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {notifications.filter((n) => n.kind !== "workspace_invite").length === 0 &&
            pendingInvitations.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto h-6 w-6 text-cu-text-muted/60" />
                <p className="mt-2 text-xs font-medium text-cu-text">You&apos;re all caught up</p>
                <p className="mt-0.5 text-[11px] text-cu-text-muted">
                  Workspace invites, assignments, and meeting alerts appear here live.
                </p>
              </div>
            ) : (
              notifications
                .filter((item) => item.kind !== "workspace_invite")
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid="user-notification-item"
                    onClick={() => {
                      if (!item.isRead) {
                        void markUserNotificationRead(item.id).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["userNotifications", userId] })
                        );
                      }
                      if (item.href) {
                        setOpen(false);
                        router.push(item.href);
                      }
                    }}
                    className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-cu-hover ${
                      item.isRead ? "opacity-75" : "bg-cu-accent-soft/15"
                    }`}
                  >
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cu-surface-muted text-cu-accent-text">
                      {item.kind === "meeting_invite" ? (
                        <CalendarClock className="h-3.5 w-3.5" />
                      ) : item.kind === "role_changed" || item.kind === "member_removed" ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : (
                        <Users className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-cu-text">
                          {item.title}
                        </p>
                        {!item.isRead ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-cu-accent" />
                        ) : null}
                      </div>
                      {item.body ? (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-cu-text-secondary">
                          {item.body}
                        </p>
                      ) : null}
                    </div>
                  </button>
                ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
