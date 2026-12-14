"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Clock,
  ExternalLink,
  HelpCircle,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { useWorkspacePermissions } from "@/hooks/useWorkspacePermissions";
import { createClient } from "@/lib/supabase/client";
import { assignUserToTask, listWorkspaceProfiles } from "@/lib/supabase/data";
import {
  createMeeting,
  createQuickTask,
  deleteMeeting,
  inviteMeetingMembers,
  listMeetings,
  MeetingRecord,
  updateMeeting,
  updateMeetingRsvp,
} from "@/lib/supabase/suite";
import { listWorkspaceSpaces } from "@/lib/supabase/phase5";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "@/features/suite/HubFrame";

function toLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function MeetingsPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const permissions = useWorkspacePermissions(workspaceId);
  const queryClient = useQueryClient();
  const rtSuffix = useId().replace(/[^a-zA-Z0-9]/g, "");

  // Schedule form state
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState(() => {
    const d = new Date(Date.now() + 3600_000);
    d.setMinutes(0, 0, 0);
    return toLocalDatetimeInput(d.toISOString());
  });
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [agenda, setAgenda] = useState("");
  const [spaceId, setSpaceId] = useState("");
  const [selectedInvitees, setSelectedInvitees] = useState<string[]>([]);

  // Card expansion, editing & action items state
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingMeetingId, setEditingMeetingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editStartsAt, setEditStartsAt] = useState("");
  const [editDuration, setEditDuration] = useState(30);
  const [editAgenda, setEditAgenda] = useState("");
  const [extraInviteeByMeeting, setExtraInviteeByMeeting] = useState<Record<string, string>>({});
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [actionItemDraft, setActionItemDraft] = useState<Record<string, string>>({});
  const [actionAssignee, setActionAssignee] = useState<Record<string, string>>({});
  const [createdTasksByMeeting, setCreatedTasksByMeeting] = useState<
    Record<string, Array<{ id: string; title: string; assigneeName?: string }>>
  >({});
  const [statusFilter, setStatusFilter] = useState<"all" | "upcoming" | "ended">("all");
  const [error, setError] = useState("");

  const meetings = useQuery({
    queryKey: ["meetings", workspaceId],
    queryFn: () => listMeetings(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["peopleProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const spaces = useQuery({
    queryKey: ["meetingSpaces", workspaceId],
    queryFn: () => listWorkspaceSpaces(workspaceId),
    enabled: Boolean(workspaceId),
  });

  // Live Supabase Realtime sync for meetings & concurrent multi-user RSVPs
  useEffect(() => {
    if (!workspaceId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`meetings-live:${workspaceId}:${rtSuffix}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "meetings",
          filter: `workspace_id=eq.${workspaceId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "meeting_invitees",
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, queryClient, rtSuffix]);

  const nameById = useMemo(
    () => new Map((people.data ?? []).map((p) => [p.id, p.signUpFullName || p.signUpEmail || "Member"])),
    [people.data]
  );
  const spaceById = useMemo(
    () => new Map((spaces.data ?? []).map((s) => [s.id, s.name])),
    [spaces.data]
  );

  const visibleMeetings = useMemo(() => {
    const rows = meetings.data ?? [];
    if (statusFilter === "upcoming") return rows.filter((m) => m.status !== "ended");
    if (statusFilter === "ended") return rows.filter((m) => m.status === "ended");
    return rows;
  }, [meetings.data, statusFilter]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["meetings", workspaceId] });

  const toggleInvitee = (uid: string) => {
    setSelectedInvitees((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSchedule = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      await createMeeting(workspaceId, title.trim(), {
        startsAt: startsAt ? new Date(startsAt).toISOString() : new Date().toISOString(),
        durationMinutes,
        agenda: agenda.trim(),
        spaceId: spaceId || null,
        inviteeIds: selectedInvitees,
      });
      setTitle("");
      setAgenda("");
      setSelectedInvitees([]);
      toast.success("Meeting scheduled & live invitations sent");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not schedule meeting.");
    }
  };

  const openEditMeeting = (meeting: MeetingRecord) => {
    setEditingMeetingId(meeting.id);
    setEditTitle(meeting.title);
    setEditStartsAt(toLocalDatetimeInput(meeting.startsAt));
    setEditDuration(meeting.durationMinutes || 30);
    setEditAgenda(meeting.agenda || "");
  };

  const handleSaveEdit = async (meetingId: string) => {
    if (!editTitle.trim()) return;
    setError("");
    try {
      await updateMeeting(meetingId, {
        title: editTitle.trim(),
        startsAt: editStartsAt ? new Date(editStartsAt).toISOString() : undefined,
        durationMinutes: editDuration,
        agenda: editAgenda.trim(),
      });
      setEditingMeetingId(null);
      toast.success("Meeting updated");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update meeting.");
    }
  };

  const handleConvertActionItem = async (meeting: MeetingRecord) => {
    const taskTitle = (actionItemDraft[meeting.id] ?? "").trim();
    if (!taskTitle) return;
    setError("");
    try {
      const created = await createQuickTask(
        workspaceId,
        taskTitle,
        `Action item from meeting "${meeting.title}".`
      );
      const assigneeId = actionAssignee[meeting.id];
      if (assigneeId && created?.id) {
        await assignUserToTask(assigneeId, "", "", created.id);
      }
      if (created?.id) {
        setCreatedTasksByMeeting((prev) => ({
          ...prev,
          [meeting.id]: [
            ...(prev[meeting.id] ?? []),
            {
              id: created.id,
              title: taskTitle,
              assigneeName: assigneeId ? nameById.get(assigneeId) : undefined,
            },
          ],
        }));
      }
      setActionItemDraft((prev) => ({ ...prev, [meeting.id]: "" }));
      toast.success(
        assigneeId
          ? `Created task "${taskTitle}" & notified ${nameById.get(assigneeId) ?? "assignee"}`
          : `Created task "${taskTitle}"`
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["myTasks"] }),
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create task from action item.");
    }
  };

  return (
    <HubFrame
      title="Meetings & SyncUps"
      subtitle="Schedule team meetings with live multi-user RSVPs, collaborative notes, SyncUp rooms, and one-click Action Item to Task conversion."
      error={error || (meetings.error instanceof Error ? meetings.error.message : "")}
      actions={
        <div className="flex items-center gap-1 rounded-lg border border-cu-border bg-cu-surface p-0.5 text-xs">
          {(
            [
              ["all", "All"],
              ["upcoming", "Upcoming & Live"],
              ["ended", "Ended"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                statusFilter === val
                  ? "bg-cu-accent text-white"
                  : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {/* Schedule Meeting Card */}
      <form
        data-testid="schedule-meeting-form"
        onSubmit={(e) => void handleSchedule(e)}
        className="mb-6 space-y-3 rounded-xl border border-cu-border bg-cu-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
            <CalendarClock className="h-3.5 w-3.5 text-cu-accent-text" />
            Schedule Meeting
          </h2>
          <span className="text-[11px] text-cu-text-muted">
            Invited teammates receive live in-app Bell notifications
          </span>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <input
            data-testid="meeting-title-input"
            className={`${fieldClass} lg:col-span-2`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Meeting title (e.g. Weekly Sprint Sync)"
            aria-label="Meeting title"
            required
          />
          <input
            type="datetime-local"
            aria-label="Meeting date and time"
            className={fieldClass}
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
          />
          <select
            aria-label="Meeting duration"
            className={fieldClass}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
          >
            <option value={15}>15 minutes</option>
            <option value={30}>30 minutes</option>
            <option value={45}>45 minutes</option>
            <option value={60}>60 minutes</option>
          </select>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <input
            data-testid="meeting-agenda-input"
            className={`${fieldClass} sm:col-span-2`}
            value={agenda}
            onChange={(e) => setAgenda(e.target.value)}
            placeholder="Agenda / talking points (optional)"
            aria-label="Meeting agenda"
          />
          <select
            aria-label="Linked Space"
            className={fieldClass}
            value={spaceId}
            onChange={(e) => setSpaceId(e.target.value)}
          >
            <option value="">Linked Space (optional)</option>
            {(spaces.data ?? []).map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.name}
              </option>
            ))}
          </select>
        </div>

        {(people.data ?? []).filter((p) => p.id !== userId).length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-cu-text-secondary">
              Invite Workspace Members ({selectedInvitees.length} selected):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(people.data ?? [])
                .filter((p) => p.id !== userId)
                .map((person) => {
                  const active = selectedInvitees.includes(person.id);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      data-testid={`meeting-invite-chip-${person.id}`}
                      onClick={() => toggleInvitee(person.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                          : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                      }`}
                    >
                      <Users className="h-3 w-3" />
                      {person.signUpFullName || person.signUpEmail}
                    </button>
                  );
                })}
            </div>
          </div>
        ) : null}

        <div className="flex justify-end">
          <PrimaryButton type="submit" data-testid="schedule-meeting-submit">
            <span className="inline-flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> Schedule Meeting
            </span>
          </PrimaryButton>
        </div>
      </form>

      {/* Meetings List */}
      {visibleMeetings.length === 0 ? (
        <EmptyCreate
          title="No meetings scheduled"
          body="Schedule a meeting above to get a dedicated chat channel, live RSVP tracking, SyncUp room, and action items."
          label="Start Instant SyncUp"
          onClick={() =>
            void createMeeting(workspaceId, "Team SyncUp").then(() => {
              toast.success("SyncUp created");
              return refresh();
            })
          }
        />
      ) : (
        <ul className="space-y-3">
          {visibleMeetings.map((meeting) => {
            const myInvite = meeting.invitees.find((inv) => inv.userId === userId);
            const myRsvp = myInvite?.rsvpStatus ?? "pending";
            const isExpanded = expandedId === meeting.id;
            const isEditing = editingMeetingId === meeting.id;
            const canManage =
              permissions.isOwnerOrAdmin || (Boolean(userId) && meeting.createdBy === userId);
            const currentNotes = notesDraft[meeting.id] ?? meeting.notes ?? meeting.transcript ?? "";
            const hostName = nameById.get(meeting.hostId || meeting.createdBy || "") ?? "Workspace Member";

            const goingCount = meeting.invitees.filter((i) => i.rsvpStatus === "going").length;
            const maybeCount = meeting.invitees.filter((i) => i.rsvpStatus === "maybe").length;
            const declinedCount = meeting.invitees.filter((i) => i.rsvpStatus === "declined").length;
            const uninvitedPeople = (people.data ?? []).filter(
              (p) => !meeting.invitees.some((inv) => inv.userId === p.id)
            );
            const convertedTasks = createdTasksByMeeting[meeting.id] ?? [];

            return (
              <li
                key={meeting.id}
                data-testid="meeting-card"
                data-meeting-id={meeting.id}
                className="space-y-3 rounded-xl border border-cu-border bg-cu-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-cu-text">{meeting.title}</h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                          meeting.status === "live"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : meeting.status === "ended"
                              ? "bg-cu-page text-cu-text-muted border border-cu-border"
                              : "bg-cu-accent-soft text-cu-accent-text"
                        }`}
                      >
                        {meeting.status === "live"
                          ? "Live Now"
                          : meeting.status === "ended"
                            ? "Ended"
                            : "Scheduled"}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary">
                        <Clock className="h-3 w-3" />
                        {meeting.durationMinutes} min
                      </span>
                      {meeting.spaceId && spaceById.get(meeting.spaceId) ? (
                        <span className="rounded-full bg-cu-accent-soft px-2 py-0.5 text-[10px] font-medium text-cu-accent-text">
                          {spaceById.get(meeting.spaceId)}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-cu-text-muted">
                      {meeting.startsAt ? new Date(meeting.startsAt).toLocaleString() : "Unscheduled"} · Hosted by{" "}
                      <span className="font-medium text-cu-text-secondary">{hostName}</span>
                    </p>
                    {meeting.agenda ? (
                      <p className="text-xs text-cu-text-secondary">{meeting.agenda}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/${workspaceId}/syncup/${meeting.id}`}
                      data-testid={`open-syncup-${meeting.id}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover"
                    >
                      <Video className="h-3.5 w-3.5" /> Join SyncUp
                    </Link>
                    {meeting.channelId ? (
                      <Link
                        href={`/${workspaceId}/chat?channel=${meeting.channelId}`}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> Chat
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      data-testid={`meeting-notes-toggle-${meeting.id}`}
                      onClick={() => setExpandedId(isExpanded ? null : meeting.id)}
                      className="h-8 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
                    >
                      {isExpanded ? "Hide Notes" : "Notes & Actions"}
                    </button>
                    {canManage ? (
                      <>
                        <button
                          type="button"
                          aria-label={`Edit ${meeting.title}`}
                          data-testid={`meeting-edit-${meeting.id}`}
                          onClick={() => (isEditing ? setEditingMeetingId(null) : openEditMeeting(meeting))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-cu-border bg-cu-page text-cu-text-muted hover:text-cu-text"
                        >
                          {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${meeting.title}`}
                          data-testid={`meeting-delete-${meeting.id}`}
                          onClick={() =>
                            void deleteMeeting(meeting.id)
                              .then(() => {
                                toast.success("Meeting deleted");
                                return refresh();
                              })
                              .catch((c) => setError(c instanceof Error ? c.message : "Could not delete meeting."))
                          }
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-cu-border bg-cu-page text-cu-text-muted hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                {/* Host / Admin Inline Edit & Reschedule Panel */}
                {isEditing && canManage ? (
                  <div className="space-y-2.5 rounded-lg border border-cu-accent/40 bg-cu-page p-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-cu-text">
                      <span>Edit &amp; Reschedule Meeting</span>
                      {meeting.status !== "ended" ? (
                        <button
                          type="button"
                          onClick={() =>
                            void updateMeeting(meeting.id, { status: "ended" }).then(() => {
                              setEditingMeetingId(null);
                              toast.success("Meeting marked as ended");
                              return refresh();
                            })
                          }
                          className="text-[11px] font-medium text-rose-500 hover:underline"
                        >
                          End / Cancel Meeting
                        </button>
                      ) : null}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        className={fieldClass}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        aria-label="Edit meeting title"
                      />
                      <input
                        type="datetime-local"
                        className={fieldClass}
                        value={editStartsAt}
                        onChange={(e) => setEditStartsAt(e.target.value)}
                        aria-label="Edit meeting start time"
                      />
                      <select
                        className={fieldClass}
                        value={editDuration}
                        onChange={(e) => setEditDuration(Number(e.target.value))}
                        aria-label="Edit meeting duration"
                      >
                        <option value={15}>15 minutes</option>
                        <option value={30}>30 minutes</option>
                        <option value={45}>45 minutes</option>
                        <option value={60}>60 minutes</option>
                      </select>
                    </div>
                    <input
                      className={fieldClass}
                      value={editAgenda}
                      onChange={(e) => setEditAgenda(e.target.value)}
                      placeholder="Update agenda…"
                      aria-label="Edit meeting agenda"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingMeetingId(null)}
                        className="h-8 rounded-lg border border-cu-border bg-cu-surface px-3 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
                      >
                        Cancel
                      </button>
                      <PrimaryButton type="button" onClick={() => void handleSaveEdit(meeting.id)}>
                        Save Changes
                      </PrimaryButton>
                    </div>
                  </div>
                ) : null}

                {/* Live RSVP Summary & Attendees Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-cu-border pt-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span
                      data-testid={`rsvp-summary-${meeting.id}`}
                      className="rounded-md bg-cu-page px-2 py-0.5 font-semibold text-cu-text-secondary border border-cu-border"
                    >
                      {goingCount} Going · {maybeCount} Maybe · {declinedCount} Declined
                    </span>
                    {meeting.invitees.length === 0 ? (
                      <span className="text-cu-text-muted">Open to workspace</span>
                    ) : (
                      meeting.invitees.map((inv) => (
                        <span
                          key={inv.userId}
                          data-testid={`attendee-pill-${meeting.id}-${inv.userId}`}
                          className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] text-cu-text-secondary"
                        >
                          <span>{nameById.get(inv.userId) ?? "Member"}</span>
                          <span
                            className={`font-semibold capitalize ${
                              inv.rsvpStatus === "going"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : inv.rsvpStatus === "declined"
                                  ? "text-rose-600 dark:text-rose-400"
                                  : inv.rsvpStatus === "maybe"
                                    ? "text-amber-600 dark:text-amber-400"
                                    : "text-cu-text-muted"
                            }`}
                          >
                            · {inv.rsvpStatus === "pending" ? "Invited" : inv.rsvpStatus}
                          </span>
                        </span>
                      ))
                    )}
                    {canManage && uninvitedPeople.length > 0 ? (
                      <div className="inline-flex items-center gap-1">
                        <select
                          aria-label="Add invitee"
                          className="h-6 rounded-md border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                          value={extraInviteeByMeeting[meeting.id] ?? ""}
                          onChange={(e) =>
                            setExtraInviteeByMeeting((prev) => ({ ...prev, [meeting.id]: e.target.value }))
                          }
                        >
                          <option value="">+ Invite…</option>
                          {uninvitedPeople.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.signUpFullName || p.signUpEmail}
                            </option>
                          ))}
                        </select>
                        {extraInviteeByMeeting[meeting.id] ? (
                          <button
                            type="button"
                            onClick={() => {
                              const targetUid = extraInviteeByMeeting[meeting.id];
                              if (!targetUid) return;
                              void inviteMeetingMembers(meeting.id, workspaceId, [targetUid], meeting.title)
                                .then(() => {
                                  setExtraInviteeByMeeting((prev) => ({ ...prev, [meeting.id]: "" }));
                                  toast.success("Invitation sent");
                                  return refresh();
                                })
                                .catch((c) => setError(c instanceof Error ? c.message : "Could not invite member."));
                            }}
                            className="inline-flex h-6 items-center gap-1 rounded-md bg-cu-accent px-2 text-[10px] font-semibold text-white"
                          >
                            <UserPlus className="h-3 w-3" /> Send
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1 text-[11px]">
                    <span className="mr-1 text-cu-text-muted">Your RSVP:</span>
                    {(
                      [
                        { value: "going", label: "Going", Icon: CheckCircle2 },
                        { value: "maybe", label: "Maybe", Icon: HelpCircle },
                        { value: "declined", label: "Declined", Icon: XCircle },
                      ] as const
                    ).map(({ value, label, Icon }) => (
                      <button
                        key={value}
                        type="button"
                        data-testid={`rsvp-${value}-${meeting.id}`}
                        onClick={() =>
                          void updateMeetingRsvp(meeting.id, value)
                            .then(() => {
                              toast.success(`RSVP updated to ${label}`);
                              return refresh();
                            })
                            .catch((c) => setError(c instanceof Error ? c.message : "Could not update RSVP."))
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition-colors ${
                          myRsvp === value
                            ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                            : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                        {label === "Declined" ? "Decline" : label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Expandable Collaborative Notes & Action Item -> Task */}
                {isExpanded ? (
                  <div className="grid gap-3 border-t border-cu-border pt-3 md:grid-cols-2">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-cu-text">Collaborative Notes</span>
                        <button
                          type="button"
                          data-testid={`meeting-save-notes-${meeting.id}`}
                          onClick={() =>
                            void updateMeeting(meeting.id, { notes: currentNotes, transcript: currentNotes })
                              .then(() => {
                                toast.success("Notes saved");
                                return refresh();
                              })
                              .catch((c) => setError(c instanceof Error ? c.message : "Could not save notes."))
                          }
                          className="rounded-md bg-cu-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cu-accent-hover"
                        >
                          Save Notes
                        </button>
                      </div>
                      <textarea
                        rows={4}
                        data-testid={`meeting-notes-textarea-${meeting.id}`}
                        value={currentNotes}
                        onChange={(e) =>
                          setNotesDraft((prev) => ({ ...prev, [meeting.id]: e.target.value }))
                        }
                        placeholder="Capture decisions, blockers, and follow-ups…"
                        className="w-full rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
                      />
                    </div>

                    <div className="space-y-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-cu-text">
                        <CheckSquare className="h-3.5 w-3.5 text-cu-accent-text" />
                        Convert Action Item to ClickUp Task
                      </span>
                      <div className="flex flex-col gap-2">
                        <input
                          data-testid={`meeting-action-input-${meeting.id}`}
                          className={fieldClass}
                          value={actionItemDraft[meeting.id] ?? ""}
                          onChange={(e) =>
                            setActionItemDraft((prev) => ({ ...prev, [meeting.id]: e.target.value }))
                          }
                          placeholder="Action item title (e.g. Ship Q3 onboarding guide)"
                        />
                        <div className="flex gap-2">
                          <select
                            data-testid={`meeting-action-assignee-${meeting.id}`}
                            aria-label="Assign action item"
                            className={`${fieldClass} flex-1`}
                            value={actionAssignee[meeting.id] ?? ""}
                            onChange={(e) =>
                              setActionAssignee((prev) => ({ ...prev, [meeting.id]: e.target.value }))
                            }
                          >
                            <option value="">Assign to member (optional)</option>
                            {(people.data ?? []).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.signUpFullName || p.signUpEmail}
                              </option>
                            ))}
                          </select>
                          <PrimaryButton
                            type="button"
                            data-testid={`meeting-action-submit-${meeting.id}`}
                            onClick={() => void handleConvertActionItem(meeting)}
                          >
                            Create Task
                          </PrimaryButton>
                        </div>
                        {convertedTasks.length > 0 ? (
                          <div className="space-y-1 pt-1">
                            {convertedTasks.map((t) => (
                              <Link
                                key={t.id}
                                href={`/t/${t.id}`}
                                className="flex items-center justify-between rounded-md border border-cu-border bg-cu-page px-2.5 py-1.5 text-[11px] text-cu-text hover:border-cu-accent"
                              >
                                <span className="truncate font-medium">
                                  {t.title}
                                  {t.assigneeName ? ` · Assigned to ${t.assigneeName}` : ""}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0 text-cu-accent-text" />
                              </Link>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </HubFrame>
  );
}
