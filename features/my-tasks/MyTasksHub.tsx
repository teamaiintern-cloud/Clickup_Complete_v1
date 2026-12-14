"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Bell,
  Calendar as CalendarIcon,
  CalendarClock,
  Check,
  CheckCircle2,
  CheckSquare,
  Circle,
  ExternalLink,
  Filter,
  Flame,
  GripVertical,
  Kanban,
  Layers,
  List as ListIcon,
  Lock,
  MessageSquare,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import WidgetHeader from "@/components/layout/sub-nav/WidgetHeader";
import {
  ShellBreadcrumbs,
  WorkspaceBadgeIcon,
} from "@/components/layout/shell-states/ShellBreadcrumbs";
import {
  ContainerTasksViews,
  type ContainerTaskItem,
  type ContainerViewMode,
} from "@/features/views/ContainerTasksViews";
import { CuDialog } from "@/components/ui/CuDialog";
import Skeleton from "@/components/ui/Skeleton";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { createClient } from "@/lib/supabase/client";
import { listWorkspaceProfiles, updateTaskDates } from "@/lib/supabase/data";
import {
  listAssignedComments,
  setAssignedCommentResolved,
} from "@/lib/supabase/shell";
import {
  createReminder,
  deleteReminder,
  ensurePersonalList,
  listPersonalPriorities,
  listReminders,
  removePersonalPriority,
  savePersonalPriorityOrder,
  updateReminder,
} from "@/lib/supabase/productivity";
import {
  formatEntityTitle,
  formatPriorityLabel,
  formatStatusLabel,
} from "@/lib/formatLabels";
import { TimeEstimateControl } from "@/features/tasks/components/TimeEstimateControl";
import { dateInputToIso, isoToDateInput, validateDateRange } from "@/lib/dateHelpers";

type MyTasksTab =
  | "assigned"
  | "today"
  | "priorities"
  | "personal-list"
  | "comments"
  | "reminders";

type GroupByMode = "due" | "status" | "priority" | "list";
type SortByMode = "due" | "priority" | "name" | "status";
type ScopeMode = "assigned" | "created" | "all";

interface RichMyTask extends ContainerTaskItem {
  creatorId: string;
  description: string;
  timeEstimateMinutes?: number | null;
  subtaskCount: number;
  subtaskDoneCount: number;
  isAssignedToMe: boolean;
}

const PRIORITY_RANK: Record<string, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  medium: 2,
  low: 3,
  "": 4,
};

const STATUS_OPTIONS = [
  { key: "todo", label: "To Do", dot: "bg-slate-400", badge: "bg-slate-500/15 text-slate-600 dark:text-slate-300" },
  { key: "in_progress", label: "In Progress", dot: "bg-sky-500", badge: "bg-sky-500/15 text-sky-600 dark:text-sky-400" },
  { key: "completed", label: "Completed", dot: "bg-emerald-500", badge: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
] as const;

function normalizeStatusKey(status: string): "todo" | "in_progress" | "completed" {
  const s = (status || "").toLowerCase();
  if (s === "completed" || s === "done" || s === "closed") return "completed";
  if (s === "in_progress" || s === "in progress") return "in_progress";
  return "todo";
}

function priorityStyle(priority: string): string {
  switch ((priority || "").toLowerCase()) {
    case "urgent":
      return "text-red-500 bg-red-500/10 border-red-500/20";
    case "high":
      return "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20";
    case "normal":
    case "medium":
      return "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/20";
    case "low":
      return "text-cu-text-muted bg-cu-surface border-cu-border";
    default:
      return "text-cu-text-muted bg-transparent border-transparent";
  }
}

function getDueBucket(task: RichMyTask, todayKey: string): {
  key: string;
  label: string;
  accent: string;
  order: number;
} {
  if (normalizeStatusKey(task.status) === "completed") {
    return { key: "done", label: "Done", accent: "text-emerald-600 dark:text-emerald-400", order: 4 };
  }
  const day = task.dueDate ? task.dueDate.slice(0, 10) : null;
  if (!day) {
    return { key: "unscheduled", label: "Unscheduled", accent: "text-cu-text-muted", order: 3 };
  }
  if (day < todayKey) {
    return { key: "overdue", label: "Overdue", accent: "text-red-600 dark:text-red-400", order: 0 };
  }
  if (day === todayKey) {
    return { key: "today", label: "Today", accent: "text-cu-accent-text", order: 1 };
  }
  return { key: "next", label: "Next", accent: "text-sky-600 dark:text-sky-400", order: 2 };
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function MyTasksHub() {
  const params = useParams();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const { userId } = useCurrentAuthUser();

  const [tab, setTab] = useState<MyTasksTab>("assigned");
  const [viewMode, setViewMode] = useState<ContainerViewMode>("list");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<ScopeMode>("assigned");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [listFilter, setListFilter] = useState<string>("all");
  const [groupBy, setGroupBy] = useState<GroupByMode>("due");
  const [sortBy, setSortBy] = useState<SortByMode>("due");
  const [showClosed, setShowClosed] = useState(true);

  const [quickTaskName, setQuickTaskName] = useState("");
  const [quickListId, setQuickListId] = useState("");
  const [quickPriority, setQuickPriority] = useState("normal");
  const [quickDueDate, setQuickDueDate] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);

  const [selectedPriorityTaskId, setSelectedPriorityTaskId] = useState("");
  const [reminderTitle, setReminderTitle] = useState("");
  const [reminderDate, setReminderDate] = useState(() =>
    new Date(Date.now() + 3600_000).toISOString().slice(0, 16)
  );
  const [activeTaskModal, setActiveTaskModal] = useState<RichMyTask | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [error, setError] = useState("");

  // Workspace profiles for assignee chips
  const profilesQuery = useQuery({
    queryKey: ["workspaceProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });

  // Workspace lists for quick-add & list filter
  const listsQuery = useQuery({
    queryKey: ["myTasksWorkspaceLists", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data: spaces } = await supabase
        .from("spaces")
        .select("id, name")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null);
      const spaceMap = new Map((spaces ?? []).map((s) => [String(s.id), String(s.name ?? "Space")]));
      const spaceIds = Array.from(spaceMap.keys());
      if (spaceIds.length === 0) return [] as Array<{ id: string; name: string; spaceName: string }>;
      const { data: lists } = await supabase
        .from("lists")
        .select("id, name, space_id, is_personal")
        .in("space_id", spaceIds)
        .is("deleted_at", null)
        .order("created_at", { ascending: true });
      return (lists ?? [])
        .filter((l) => !l.is_personal)
        .map((l) => ({
          id: String(l.id),
          name: String(l.name ?? "List"),
          spaceName: spaceMap.get(String(l.space_id)) ?? "Space",
        }));
    },
    enabled: Boolean(workspaceId),
  });

  // 1. Assigned & Created Tasks with real assignees + subtask counts
  const myTasksQuery = useQuery({
    queryKey: ["myTasksAssigned", workspaceId, userId],
    queryFn: async () => {
      const supabase = createClient();
      const [{ data: assignments, error: aErr }, { data: createdRows, error: cErr }] =
        await Promise.all([
          supabase.from("task_assignees").select("task_id").eq("user_id", userId),
          supabase
            .from("tasks")
            .select(
              "id, custom_id, list_id, creator_id, task_name, details, status, priority, start_date, due_date, time_estimate_minutes, task_type, lists!tasks_list_id_fkey!inner(name, is_personal, spaces!inner(name, workspace_id))"
            )
            .eq("creator_id", userId)
            .eq("lists.spaces.workspace_id", workspaceId)
            .is("deleted_at", null)
            .is("archived_at", null)
            .order("due_date", { ascending: true, nullsFirst: false })
            .limit(150),
        ]);
      if (aErr) throw new Error(aErr.message);
      if (cErr) throw new Error(cErr.message);

      const assignedIdSet = new Set((assignments ?? []).map((r) => String(r.task_id)));
      const assignedIds = Array.from(assignedIdSet);
      const assignedTaskRows: Array<Record<string, unknown>> = [];

      // Chunk to stay safely within PostgREST URL limits
      for (let i = 0; i < assignedIds.length; i += 80) {
        const chunk = assignedIds.slice(i, i + 80);
        const { data: rows, error: tErr } = await supabase
          .from("tasks")
          .select(
            "id, custom_id, list_id, creator_id, task_name, details, status, priority, start_date, due_date, time_estimate_minutes, task_type, lists!tasks_list_id_fkey!inner(name, is_personal, spaces!inner(name, workspace_id))"
          )
          .in("id", chunk)
          .eq("lists.spaces.workspace_id", workspaceId)
          .is("deleted_at", null)
          .is("archived_at", null);
        if (tErr) throw new Error(tErr.message);
        assignedTaskRows.push(...((rows ?? []) as Array<Record<string, unknown>>));
      }

      const combinedMap = new Map<string, Record<string, unknown>>();
      for (const r of [...assignedTaskRows, ...((createdRows ?? []) as Array<Record<string, unknown>>)]) {
        combinedMap.set(String(r.id), r);
      }

      const allIds = Array.from(combinedMap.keys());
      const assigneesByTask = new Map<string, string[]>();
      const subtasksByTask = new Map<string, { total: number; done: number }>();

      if (allIds.length > 0) {
        const [{ data: taRows }, { data: stRows }] = await Promise.all([
          supabase.from("task_assignees").select("task_id, user_id").in("task_id", allIds.slice(0, 150)),
          supabase.from("subtasks").select("task_id, status").in("task_id", allIds.slice(0, 150)),
        ]);
        for (const r of taRows ?? []) {
          const tid = String(r.task_id);
          const list = assigneesByTask.get(tid) ?? [];
          list.push(String(r.user_id));
          assigneesByTask.set(tid, list);
        }
        for (const r of stRows ?? []) {
          const tid = String(r.task_id);
          const cur = subtasksByTask.get(tid) ?? { total: 0, done: 0 };
          cur.total += 1;
          if (normalizeStatusKey(String(r.status ?? "")) === "completed") cur.done += 1;
          subtasksByTask.set(tid, cur);
        }
      }

      const profileById = new Map(
        (profilesQuery.data ?? []).map((p) => [
          p.id,
          { id: p.id, name: p.signUpFullName || p.signUpEmail || "Member", email: p.signUpEmail },
        ])
      );

      return Array.from(combinedMap.values()).map((row): RichMyTask => {
        const id = String(row.id);
        const listObj = Array.isArray(row.lists) ? row.lists[0] : (row.lists as Record<string, unknown> | null);
        const spaceObj =
          listObj && "spaces" in listObj
            ? Array.isArray(listObj.spaces)
              ? listObj.spaces[0]
              : (listObj.spaces as Record<string, unknown> | null)
            : null;
        const st = subtasksByTask.get(id) ?? { total: 0, done: 0 };
        const userIds = assigneesByTask.get(id) ?? [];
        return {
          id,
          customId: row.custom_id ? String(row.custom_id) : null,
          listId: String(row.list_id),
          listName: listObj?.name ? String(listObj.name) : "List",
          spaceName: spaceObj?.name ? String(spaceObj.name) : undefined,
          creatorId: row.creator_id ? String(row.creator_id) : "",
          taskName: formatEntityTitle(row.task_name as string, "Untitled Task"),
          description: String(row.details ?? ""),
          status: String(row.status ?? "todo"),
          priority: String(row.priority ?? ""),
          startDate: row.start_date ? String(row.start_date) : null,
          dueDate: row.due_date ? String(row.due_date) : null,
          timeEstimateMinutes:
            typeof row.time_estimate_minutes === "number"
              ? row.time_estimate_minutes
              : null,
          taskType: row.task_type ? String(row.task_type) : "task",
          assignees: userIds.map((uid) => profileById.get(uid) ?? { id: uid, name: "Member" }),
          subtaskCount: st.total,
          subtaskDoneCount: st.done,
          isAssignedToMe: assignedIdSet.has(id),
        };
      });
    },
    enabled: Boolean(workspaceId && userId),
  });

  // 2. Personal Priorities (LineUp)
  const prioritiesQuery = useQuery({
    queryKey: ["personalPriorities", workspaceId],
    queryFn: () => listPersonalPriorities(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const readableTasksQuery = useQuery({
    queryKey: ["myTasksReadablePool", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error: err } = await supabase
        .from("tasks")
        .select("id, task_name, status, priority, due_date, lists!tasks_list_id_fkey!inner(name, spaces!inner(workspace_id))")
        .eq("lists.spaces.workspace_id", workspaceId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("updated_at", { ascending: false })
        .limit(80);
      if (err) throw new Error(err.message);
      return (data ?? []).map((t) => {
        const listObj = Array.isArray(t.lists) ? t.lists[0] : t.lists;
        return {
          id: String(t.id),
          taskName: formatEntityTitle(t.task_name as string, "Untitled Task"),
          status: String(t.status ?? "todo"),
          priority: String(t.priority ?? ""),
          dueDate: t.due_date ? String(t.due_date) : null,
          listName: listObj?.name ? String(listObj.name) : "List",
        };
      });
    },
    enabled: Boolean(workspaceId),
  });

  // 3. Strictly private Personal List
  const personalListQuery = useQuery({
    queryKey: ["personalList", workspaceId],
    queryFn: () => ensurePersonalList(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const personalTasksQuery = useQuery({
    queryKey: ["personalListTasks", personalListQuery.data],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error: err } = await supabase
        .from("tasks")
        .select("id, custom_id, list_id, creator_id, task_name, details, status, priority, start_date, due_date, task_type")
        .eq("list_id", personalListQuery.data)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("created_at", { ascending: false });
      if (err) throw new Error(err.message);
      return (data ?? []).map(
        (t): RichMyTask => ({
          id: String(t.id),
          customId: t.custom_id ? String(t.custom_id) : null,
          listId: String(t.list_id),
          listName: "Personal List",
          creatorId: t.creator_id ? String(t.creator_id) : "",
          taskName: formatEntityTitle(t.task_name as string, "Untitled Task"),
          description: String(t.details ?? ""),
          status: String(t.status ?? "todo"),
          priority: String(t.priority ?? ""),
          startDate: t.start_date ? String(t.start_date) : null,
          dueDate: t.due_date ? String(t.due_date) : null,
          taskType: t.task_type ? String(t.task_type) : "task",
          subtaskCount: 0,
          subtaskDoneCount: 0,
          isAssignedToMe: true,
        })
      );
    },
    enabled: Boolean(personalListQuery.data),
  });

  // 4. Assigned Comments
  const assignedCommentsQuery = useQuery({
    queryKey: ["assignedComments", workspaceId],
    queryFn: () => listAssignedComments(workspaceId),
    enabled: Boolean(workspaceId),
  });

  // 5. Reminders
  const remindersQuery = useQuery({
    queryKey: ["reminders", workspaceId],
    queryFn: () => listReminders(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const allMyTasks = myTasksQuery.data ?? [];
  const assignedTasks = useMemo(
    () => allMyTasks.filter((t) => t.isAssignedToMe),
    [allMyTasks]
  );
  const personalTasks = personalTasksQuery.data ?? [];
  const priorities = prioritiesQuery.data ?? [];
  const assignedComments = assignedCommentsQuery.data ?? [];
  const unresolvedCommentsCount = useMemo(
    () => assignedComments.filter((c) => !c.resolvedAt).length,
    [assignedComments]
  );
  const reminders = remindersQuery.data ?? [];
  const openRemindersCount = useMemo(
    () => reminders.filter((r) => !r.completedAt).length,
    [reminders]
  );

  const todayKey = new Date().toISOString().slice(0, 10);

  const { overdueTasks, todayTasks, todayAndOverdueCombined } = useMemo(() => {
    const byId = new Map<string, RichMyTask>();
    for (const t of [...assignedTasks, ...personalTasks]) {
      byId.set(t.id, t);
    }
    const openWithDue = Array.from(byId.values()).filter(
      (t) => normalizeStatusKey(t.status) !== "completed" && Boolean(t.dueDate)
    );
    const overdue = openWithDue.filter((t) => (t.dueDate ?? "").slice(0, 10) < todayKey);
    const today = openWithDue.filter((t) => (t.dueDate ?? "").slice(0, 10) === todayKey);
    return {
      overdueTasks: overdue,
      todayTasks: today,
      todayAndOverdueCombined: [...overdue, ...today],
    };
  }, [assignedTasks, personalTasks, todayKey]);

  const priorityIdSet = useMemo(() => new Set(priorities.map((p) => p.taskId)), [priorities]);
  const readableTaskMap = useMemo(
    () => new Map((readableTasksQuery.data ?? []).map((t) => [t.id, t])),
    [readableTasksQuery.data]
  );
  const availablePriorityChoices = useMemo(
    () => (readableTasksQuery.data ?? []).filter((t) => !priorityIdSet.has(t.id)),
    [readableTasksQuery.data, priorityIdSet]
  );

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["myTasksAssigned", workspaceId, userId] }),
      queryClient.invalidateQueries({ queryKey: ["personalListTasks", personalListQuery.data] }),
      queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["assignedComments", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["myWork", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["assignedToMe", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
    ]);
  };

  // Filter + Sort for Assigned / Today views
  const filteredTasks = useMemo(() => {
    const source =
      tab === "today"
        ? todayAndOverdueCombined
        : scope === "assigned"
          ? assignedTasks
          : scope === "created"
            ? allMyTasks.filter((t) => t.creatorId === userId)
            : allMyTasks;

    const q = search.trim().toLowerCase();
    const list = source.filter((t) => {
      if (!showClosed && normalizeStatusKey(t.status) === "completed") return false;
      if (statusFilter !== "all" && normalizeStatusKey(t.status) !== statusFilter) return false;
      if (priorityFilter !== "all" && (t.priority || "none").toLowerCase() !== priorityFilter) {
        return false;
      }
      if (listFilter !== "all" && t.listId !== listFilter) return false;
      if (q) {
        const hay = `${t.taskName} ${t.customId ?? ""} ${t.listName ?? ""} ${t.spaceName ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "priority") {
        return (PRIORITY_RANK[a.priority.toLowerCase()] ?? 4) - (PRIORITY_RANK[b.priority.toLowerCase()] ?? 4);
      }
      if (sortBy === "name") return a.taskName.localeCompare(b.taskName);
      if (sortBy === "status") return a.status.localeCompare(b.status);
      // default: due date ascending, nulls last
      if (!a.dueDate && !b.dueDate) return a.taskName.localeCompare(b.taskName);
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    });
  }, [
    tab,
    todayAndOverdueCombined,
    scope,
    assignedTasks,
    allMyTasks,
    userId,
    search,
    showClosed,
    statusFilter,
    priorityFilter,
    listFilter,
    sortBy,
  ]);

  // Grouped buckets for List view
  const groupedSections = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; accent: string; order: number; items: RichMyTask[] }
    >();

    for (const task of filteredTasks) {
      let key: string;
      let label: string;
      let accent: string;
      let order: number;

      if (groupBy === "due") {
        const b = getDueBucket(task, todayKey);
        key = b.key;
        label = b.label;
        accent = b.accent;
        order = b.order;
      } else if (groupBy === "status") {
        const s = normalizeStatusKey(task.status);
        key = s;
        label = formatStatusLabel(s);
        accent =
          s === "completed"
            ? "text-emerald-600 dark:text-emerald-400"
            : s === "in_progress"
              ? "text-sky-600 dark:text-sky-400"
              : "text-cu-text-secondary";
        order = s === "in_progress" ? 0 : s === "todo" ? 1 : 2;
      } else if (groupBy === "priority") {
        const p = (task.priority || "").toLowerCase();
        key = p || "none";
        label = p ? formatPriorityLabel(p) : "No Priority";
        accent =
          p === "urgent"
            ? "text-red-500"
            : p === "high"
              ? "text-amber-600 dark:text-amber-400"
              : p === "normal" || p === "medium"
                ? "text-sky-600 dark:text-sky-400"
                : "text-cu-text-muted";
        order = PRIORITY_RANK[p] ?? 4;
      } else {
        key = task.listId;
        label = task.spaceName ? `${task.spaceName} / ${task.listName || "List"}` : task.listName || "List";
        accent = "text-cu-text";
        order = 0;
      }

      const existing = map.get(key) ?? { key, label, accent, order, items: [] };
      existing.items.push(task);
      map.set(key, existing);
    }

    return Array.from(map.values()).sort((a, b) =>
      a.order !== b.order ? a.order - b.order : a.label.localeCompare(b.label)
    );
  }, [filteredTasks, groupBy, todayKey]);

  const handleQuickCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTaskName.trim();
    const targetListId = quickListId || listsQuery.data?.[0]?.id || personalListQuery.data;
    if (!trimmed || !targetListId || !userId) return;
    setCreatingTask(true);
    setError("");
    try {
      const supabase = createClient();
      const dueIso =
        quickDueDate
          ? `${quickDueDate}T17:00:00.000Z`
          : tab === "today"
            ? `${todayKey}T17:00:00.000Z`
            : null;
      const { data: created, error: insErr } = await supabase
        .from("tasks")
        .insert({
          list_id: targetListId,
          creator_id: userId,
          task_name: trimmed,
          status: "todo",
          priority: quickPriority === "none" ? "" : quickPriority,
          due_date: dueIso,
        })
        .select("id")
        .single();
      if (insErr || !created) throw new Error(insErr?.message || "Could not create task.");

      // Auto-assign to current user so it appears immediately in Assigned to Me
      await supabase
        .from("task_assignees")
        .upsert({ task_id: created.id, user_id: userId }, { onConflict: "task_id,user_id", ignoreDuplicates: true });

      setQuickTaskName("");
      setQuickDueDate("");
      toast.success(`Created "${trimmed}"`);
      await refreshAll();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create task.");
    } finally {
      setCreatingTask(false);
    }
  };

  const handleTaskPatch = async (
    taskId: string,
    patch: { status?: string; priority?: string | null; due_date?: string | null }
  ) => {
    setBusyTaskId(taskId);
    setError("");
    try {
      const supabase = createClient();
      if (patch.due_date !== undefined) {
        await updateTaskDates(taskId, { dueDate: patch.due_date });
      }
      const updatePayload: Record<string, unknown> = {};
      if (patch.status !== undefined) updatePayload.status = patch.status;
      if (patch.priority !== undefined) updatePayload.priority = patch.priority ?? "";
      if (Object.keys(updatePayload).length > 0) {
        const { error: upErr } = await supabase.from("tasks").update(updatePayload).eq("id", taskId);
        if (upErr) throw new Error(upErr.message);
      }
      if (activeTaskModal?.id === taskId) {
        setActiveTaskModal((prev) =>
          prev
            ? {
                ...prev,
                status: patch.status ?? prev.status,
                priority: patch.priority !== undefined ? (patch.priority ?? "") : prev.priority,
                dueDate: patch.due_date !== undefined ? patch.due_date : prev.dueDate,
              }
            : null
        );
      }
      await refreshAll();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update task.");
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleSoftDeleteTask = async (task: RichMyTask) => {
    setBusyTaskId(task.id);
    setError("");
    try {
      const supabase = createClient();
      const { error: delErr } = await supabase
        .from("tasks")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", task.id);
      if (delErr) throw new Error(delErr.message);
      if (activeTaskModal?.id === task.id) setActiveTaskModal(null);
      toast.success(`Moved "${task.taskName}" to Trash`);
      await refreshAll();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete task.");
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleTogglePinLineUp = async (taskId: string) => {
    setError("");
    try {
      if (priorityIdSet.has(taskId)) {
        await removePersonalPriority(workspaceId, taskId);
        toast.success("Removed from LineUp");
      } else {
        const next = Array.from(new Set([...priorities.map((p) => p.taskId), taskId]));
        await savePersonalPriorityOrder(workspaceId, next);
        toast.success("Pinned to LineUp");
      }
      await queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update LineUp.");
    }
  };

  const handleAddPriority = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = selectedPriorityTaskId || availablePriorityChoices[0]?.id;
    if (!targetId) return;
    setError("");
    try {
      const next = Array.from(new Set([...priorities.map((p) => p.taskId), targetId]));
      await savePersonalPriorityOrder(workspaceId, next);
      setSelectedPriorityTaskId("");
      toast.success("Added to Personal Priorities");
      await queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add priority.");
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reminderTitle.trim() || !workspaceId) return;
    setError("");
    try {
      await createReminder({
        workspaceId,
        title: reminderTitle.trim(),
        remindAt: new Date(reminderDate || Date.now() + 3600_000).toISOString(),
      });
      setReminderTitle("");
      toast.success("Reminder added");
      await queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create reminder.");
    }
  };

  const tabs = [
    { id: "assigned" as const, label: "Assigned to Me", icon: CheckSquare, count: assignedTasks.length },
    { id: "today" as const, label: "Today & Overdue", icon: CalendarClock, count: todayAndOverdueCombined.length },
    { id: "priorities" as const, label: "LineUp", icon: Flame, count: priorities.length },
    { id: "personal-list" as const, label: "Personal List", icon: Lock, count: personalTasks.length },
    { id: "comments" as const, label: "Assigned Comments", icon: MessageSquare, count: unresolvedCommentsCount },
    { id: "reminders" as const, label: "Reminders", icon: Bell, count: openRemindersCount },
  ];

  const activeFiltersCount =
    (statusFilter !== "all" ? 1 : 0) +
    (priorityFilter !== "all" ? 1 : 0) +
    (listFilter !== "all" ? 1 : 0) +
    (scope !== "assigned" ? 1 : 0) +
    (!showClosed ? 1 : 0);

  return (
    <div className="flex flex-1 flex-col min-w-0 bg-cu-page text-cu-text">
      <WidgetHeader className="justify-between gap-2">
        <ShellBreadcrumbs
          items={[
            {
              label: workspace?.name || "Workspace",
              href: workspaceId ? `/${workspaceId}/home` : "/",
              icon: <WorkspaceBadgeIcon name={workspace?.name} />,
            },
            { label: "My Tasks" },
          ]}
        />
        <div className="flex items-center gap-2">
          {overdueTasks.length > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
              <AlertCircle className="h-3 w-3" />
              {overdueTasks.length} overdue
            </span>
          )}
          <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-cu-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-cu-accent-text">
            {todayTasks.length} due today
          </span>
        </div>
      </WidgetHeader>

      {/* Unified 40px My Tasks Tab Bar */}
      <div
        data-testid="unified-view-bar"
        className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-cu-border bg-cu-page px-4 overflow-x-auto"
      >
        <div className="flex items-center gap-1">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`my-tasks-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`relative inline-flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors ${
                  active
                    ? "text-cu-accent-text"
                    : "text-cu-text-secondary hover:text-cu-text"
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{item.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    active
                      ? "bg-cu-accent-soft text-cu-accent-text"
                      : "bg-cu-surface text-cu-text-muted"
                  }`}
                >
                  {item.count}
                </span>
                {active && (
                  <span className="absolute bottom-0 left-1 right-1 h-0.5 rounded-full bg-cu-accent" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-6">
        {(error || (myTasksQuery.isError && myTasksQuery.error instanceof Error)) && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400"
          >
            <span>
              {error ||
                (myTasksQuery.error instanceof Error
                  ? myTasksQuery.error.message
                  : "Could not load tasks.")}
            </span>
            {error ? (
              <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        )}

        {/* ASSIGNED TO ME & TODAY / OVERDUE */}
        {(tab === "assigned" || tab === "today") && (
          <section
            className="space-y-4"
            data-testid={tab === "assigned" ? "my-tasks-assigned-panel" : "my-tasks-today-panel"}
          >
            {/* Header & View Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-cu-text">
                  {tab === "assigned" ? "Assigned to Me" : "Today & Overdue"}
                </h1>
                <p className="text-xs text-cu-text-muted">
                  {tab === "assigned"
                    ? `${filteredTasks.length} tasks matching your filters across ${workspace?.name || "your workspace"}.`
                    : `${overdueTasks.length} overdue and ${todayTasks.length} due today.`}
                </p>
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg border border-cu-border bg-cu-surface p-0.5">
                {(
                  [
                    ["list", ListIcon, "List"],
                    ["board", Kanban, "Board"],
                    ["calendar", CalendarIcon, "Calendar"],
                  ] as const
                ).map(([id, Icon, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`my-tasks-view-${id}`}
                    onClick={() => setViewMode(id)}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
                      viewMode === id
                        ? "bg-cu-page text-cu-text shadow-cu-1"
                        : "text-cu-text-secondary hover:text-cu-text"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* ClickUp Filter, Group & Sort Toolbar */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-surface/70 p-2.5">
              <div className="relative min-w-[180px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cu-text-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search my tasks..."
                  aria-label="Search my tasks"
                  className="h-8 w-full rounded-lg border border-cu-border bg-cu-page pl-8 pr-2.5 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
                />
              </div>

              {tab === "assigned" && (
                <select
                  aria-label="Task scope"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as ScopeMode)}
                  className="h-8 rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
                >
                  <option value="assigned">Assigned to Me</option>
                  <option value="created">Created by Me</option>
                  <option value="all">All My Tasks</option>
                </select>
              )}

              <div className="flex items-center gap-1 text-xs text-cu-text-muted">
                <Layers className="h-3.5 w-3.5" />
                <select
                  aria-label="Group by"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
                  className="h-8 rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
                >
                  <option value="due">Group: Due Date</option>
                  <option value="status">Group: Status</option>
                  <option value="priority">Group: Priority</option>
                  <option value="list">Group: List</option>
                </select>
              </div>

              <div className="flex items-center gap-1 text-xs text-cu-text-muted">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <select
                  aria-label="Sort by"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortByMode)}
                  className="h-8 rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
                >
                  <option value="due">Sort: Due Date</option>
                  <option value="priority">Sort: Priority</option>
                  <option value="name">Sort: Name</option>
                  <option value="status">Sort: Status</option>
                </select>
              </div>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>

              <select
                aria-label="Filter by priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="h-8 rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
              >
                <option value="all">All Priorities</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </select>

              {(listsQuery.data ?? []).length > 0 && (
                <select
                  aria-label="Filter by list"
                  value={listFilter}
                  onChange={(e) => setListFilter(e.target.value)}
                  className="h-8 max-w-[160px] rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
                >
                  <option value="all">All Lists</option>
                  {(listsQuery.data ?? []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.spaceName} / {l.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => setShowClosed((v) => !v)}
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  showClosed
                    ? "border-cu-accent/40 bg-cu-accent-soft text-cu-accent-text"
                    : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {showClosed ? "Showing Done" : "Hide Done"}
              </button>

              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setPriorityFilter("all");
                    setListFilter("all");
                    setScope("assigned");
                    setShowClosed(true);
                    setSearch("");
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-cu-text-muted hover:text-cu-text"
                >
                  <Filter className="h-3 w-3" /> Reset
                </button>
              )}
            </div>

            {/* Inline Quick Add Task Bar */}
            <form
              onSubmit={handleQuickCreateTask}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-page p-2.5 shadow-cu-1"
            >
              <Plus className="ml-1 h-4 w-4 shrink-0 text-cu-accent" />
              <input
                data-testid="my-tasks-quick-add-input"
                value={quickTaskName}
                onChange={(e) => setQuickTaskName(e.target.value)}
                placeholder={
                  tab === "today"
                    ? "Add a task due today..."
                    : "Add a task assigned to you..."
                }
                aria-label="New task name"
                className="h-8 min-w-[200px] flex-1 bg-transparent text-xs text-cu-text placeholder:text-cu-text-muted focus:outline-none"
              />
              {(listsQuery.data ?? []).length > 0 && (
                <select
                  aria-label="Target list"
                  value={quickListId || listsQuery.data?.[0]?.id || ""}
                  onChange={(e) => setQuickListId(e.target.value)}
                  className="h-8 max-w-[165px] rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
                >
                  {(listsQuery.data ?? []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.spaceName} / {l.name}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="New task priority"
                value={quickPriority}
                onChange={(e) => setQuickPriority(e.target.value)}
                className="h-8 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
                <option value="none">No Priority</option>
              </select>
              <input
                type="date"
                aria-label="New task due date"
                value={quickDueDate}
                onChange={(e) => setQuickDueDate(e.target.value)}
                className="h-8 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
              />
              <button
                type="submit"
                data-testid="my-tasks-quick-add-submit"
                disabled={creatingTask || !quickTaskName.trim()}
                className="inline-flex h-8 items-center gap-1 rounded-md bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Task
              </button>
            </form>

            {/* Loading Skeletons */}
            {myTasksQuery.isLoading ? (
              <div className="space-y-2.5 rounded-xl border border-cu-border bg-cu-page p-4">
                <Skeleton height={22} width="32%" />
                <Skeleton height={38} count={4} />
              </div>
            ) : viewMode !== "list" ? (
              <ContainerTasksViews
                tasks={filteredTasks}
                view={viewMode}
                showSwitcher={false}
                defaultListId={quickListId || listsQuery.data?.[0]?.id}
                onTasksChanged={() => void refreshAll()}
                emptyLabel={
                  tab === "today"
                    ? "You are all caught up — no overdue or due-today tasks."
                    : "No tasks match your current filters."
                }
              />
            ) : groupedSections.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-cu-border bg-cu-surface/50 px-6 py-12 text-center">
                <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-cu-accent-soft text-cu-accent-text">
                  <CheckSquare className="h-5 w-5" />
                </span>
                <p className="text-sm font-semibold text-cu-text">
                  {tab === "today" ? "All caught up for today" : "No tasks found"}
                </p>
                <p className="mt-1 max-w-sm text-xs text-cu-text-muted">
                  {tab === "today"
                    ? "No overdue or due-today tasks right now. Add a task above or check Upcoming work."
                    : "Create a task above or adjust your active filters to see more work."}
                </p>
              </div>
            ) : (
              <div className="space-y-4" data-testid="my-tasks-grouped-list">
                {groupedSections.map((group) => (
                  <div
                    key={group.key}
                    className="overflow-hidden rounded-xl border border-cu-border bg-cu-page shadow-cu-1"
                  >
                    <div className="flex items-center justify-between border-b border-cu-border bg-cu-surface/80 px-3.5 py-2">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-semibold ${group.accent}`}>
                          {group.label}
                        </span>
                        <span className="rounded-full bg-cu-page px-2 py-0.5 text-[10px] font-semibold text-cu-text-muted border border-cu-border">
                          {group.items.length}
                        </span>
                      </div>
                      <span className="hidden sm:inline text-[10px] font-medium uppercase tracking-wider text-cu-text-muted">
                        Status · Priority · Due Date
                      </span>
                    </div>

                    <div className="divide-y divide-cu-border-subtle">
                      {group.items.map((task) => {
                        const statusKey = normalizeStatusKey(task.status);
                        const isDone = statusKey === "completed";
                        const isPinned = priorityIdSet.has(task.id);
                        const isOverdue =
                          !isDone && Boolean(task.dueDate) && (task.dueDate ?? "").slice(0, 10) < todayKey;
                        return (
                          <div
                            key={task.id}
                            data-testid="my-tasks-row"
                            className="group flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs hover:bg-cu-hover/50 transition-colors"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <button
                                type="button"
                                disabled={busyTaskId === task.id}
                                aria-label={isDone ? `Reopen ${task.taskName}` : `Complete ${task.taskName}`}
                                title={isDone ? "Mark as To Do" : "Mark as Completed"}
                                onClick={() =>
                                  void handleTaskPatch(task.id, {
                                    status: isDone ? "todo" : "completed",
                                  })
                                }
                                className="shrink-0 text-cu-text-muted hover:text-cu-accent transition-colors"
                              >
                                {isDone ? (
                                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                                ) : (
                                  <Circle className="h-4 w-4" />
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => setActiveTaskModal(task)}
                                className={`truncate text-left font-medium hover:text-cu-accent-text transition-colors ${
                                  isDone ? "line-through text-cu-text-muted" : "text-cu-text"
                                }`}
                              >
                                {task.taskName}
                              </button>

                              {task.subtaskCount > 0 && (
                                <span
                                  title={`${task.subtaskDoneCount} of ${task.subtaskCount} subtasks completed`}
                                  className="shrink-0 rounded bg-cu-surface px-1.5 py-0.5 text-[10px] font-medium text-cu-text-muted border border-cu-border"
                                >
                                  {task.subtaskDoneCount}/{task.subtaskCount} subtasks
                                </span>
                              )}

                              {task.listName && (
                                <span className="hidden md:inline-flex shrink-0 items-center rounded bg-cu-surface px-1.5 py-0.5 text-[10px] text-cu-text-muted">
                                  {task.spaceName ? `${task.spaceName} / ` : ""}
                                  {task.listName}
                                </span>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              {/* Pin to LineUp */}
                              <button
                                type="button"
                                title={isPinned ? "Pinned in LineUp" : "Pin to LineUp"}
                                aria-label={isPinned ? `Unpin ${task.taskName} from LineUp` : `Pin ${task.taskName} to LineUp`}
                                onClick={() => void handleTogglePinLineUp(task.id)}
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
                                  isPinned
                                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                    : "text-cu-text-muted opacity-0 group-hover:opacity-100 hover:bg-cu-surface hover:text-amber-500"
                                }`}
                              >
                                <Flame className="h-3.5 w-3.5" />
                              </button>

                              {/* Inline Status Switcher */}
                              <select
                                aria-label={`Status for ${task.taskName}`}
                                value={statusKey}
                                disabled={busyTaskId === task.id}
                                onChange={(e) =>
                                  void handleTaskPatch(task.id, { status: e.target.value })
                                }
                                className={`h-6 rounded-md border border-cu-border px-1.5 text-[11px] font-medium focus:border-cu-accent focus:outline-none ${
                                  STATUS_OPTIONS.find((s) => s.key === statusKey)?.badge ??
                                  "bg-cu-surface text-cu-text"
                                }`}
                              >
                                {STATUS_OPTIONS.map((opt) => (
                                  <option key={opt.key} value={opt.key}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>

                              {/* Inline Priority Switcher */}
                              <select
                                aria-label={`Priority for ${task.taskName}`}
                                value={(task.priority || "").toLowerCase()}
                                disabled={busyTaskId === task.id}
                                onChange={(e) =>
                                  void handleTaskPatch(task.id, {
                                    priority: e.target.value || "",
                                  })
                                }
                                className={`h-6 rounded-md border px-1.5 text-[11px] font-medium focus:border-cu-accent focus:outline-none ${priorityStyle(
                                  task.priority
                                )}`}
                              >
                                <option value="">No priority</option>
                                <option value="urgent">Urgent</option>
                                <option value="high">High</option>
                                <option value="normal">Normal</option>
                                <option value="low">Low</option>
                              </select>

                              {/* Inline Time Estimate */}
                              <TimeEstimateControl
                                taskId={task.id}
                                minutes={task.timeEstimateMinutes}
                                compact
                                testId={`my-task-estimate-${task.id}`}
                                ariaLabel={`Estimate for ${task.taskName}`}
                                onSaved={() => {
                                  void queryClient.invalidateQueries({
                                    queryKey: ["myTasksAssigned", workspaceId, userId],
                                  });
                                }}
                              />

                              {/* Inline Due Date */}
                              <input
                                type="date"
                                aria-label={`Due date for ${task.taskName}`}
                                value={isoToDateInput(task.dueDate)}
                                disabled={busyTaskId === task.id}
                                onChange={(e) => {
                                  const iso = dateInputToIso(e.target.value);
                                  const check = validateDateRange(task.startDate, iso);
                                  if (!check.valid) {
                                    toast.error(check.message);
                                    return;
                                  }
                                  void handleTaskPatch(task.id, {
                                    due_date: iso,
                                  });
                                }}
                                className={`h-6 rounded-md border bg-cu-surface px-1.5 text-[11px] focus:border-cu-accent focus:outline-none ${
                                  isOverdue
                                    ? "border-red-500/40 text-red-600 dark:text-red-400"
                                    : "border-cu-border text-cu-text"
                                }`}
                              />

                              <Link
                                href={`/t/${task.id}`}
                                title="Open full task"
                                aria-label={`Open ${task.taskName}`}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-cu-text-muted hover:bg-cu-surface hover:text-cu-accent-text"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* LINEUP / PERSONAL PRIORITIES */}
        {tab === "priorities" && (
          <section className="space-y-4" data-testid="my-tasks-priorities-panel">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold text-cu-text">LineUp — Personal Priorities</h1>
                <p className="text-xs text-cu-text-muted">
                  Pin and drag-reorder your top focus tasks for today. Visible only to you.
                </p>
              </div>
              <form onSubmit={handleAddPriority} className="flex items-center gap-1.5">
                <select
                  data-testid="my-tasks-priority-select"
                  aria-label="Choose task to prioritize"
                  value={selectedPriorityTaskId || availablePriorityChoices[0]?.id || ""}
                  onChange={(e) => setSelectedPriorityTaskId(e.target.value)}
                  className="h-8 max-w-[240px] rounded-lg border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text"
                >
                  {availablePriorityChoices.length === 0 ? (
                    <option value="">All workspace tasks added</option>
                  ) : (
                    availablePriorityChoices.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.taskName}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="submit"
                  data-testid="my-tasks-priority-add"
                  disabled={availablePriorityChoices.length === 0}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Priority</span>
                </button>
              </form>
            </div>

            {priorities.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-cu-border bg-cu-surface/50 px-6 py-12 text-center">
                <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Flame className="h-5 w-5" />
                </span>
                <p className="text-sm font-semibold text-cu-text">Your LineUp is clear</p>
                <p className="mt-1 max-w-sm text-xs text-cu-text-muted">
                  Pin your top 3–5 tasks here so your most important work always stays front and center.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-page shadow-cu-1">
                {priorities.map((item, idx) => {
                  const meta = readableTaskMap.get(item.taskId);
                  return (
                    <div
                      key={item.taskId}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", String(idx))}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from = Number(e.dataTransfer.getData("text/plain"));
                        if (Number.isNaN(from) || from === idx) return;
                        const ids = priorities.map((p) => p.taskId);
                        const [moved] = ids.splice(from, 1);
                        ids.splice(idx, 0, moved);
                        void savePersonalPriorityOrder(workspaceId, ids).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                        );
                      }}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-cu-hover/60 transition-colors"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-cu-text-muted" />
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cu-accent-soft text-[11px] font-bold text-cu-accent-text">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <Link
                            href={`/t/${item.taskId}`}
                            className="block truncate font-semibold text-cu-text hover:text-cu-accent-text"
                          >
                            {item.taskName}
                          </Link>
                          {meta && (
                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-cu-text-muted">
                              <span>{meta.listName}</span>
                              <span>·</span>
                              <span>{formatStatusLabel(meta.status)}</span>
                              {meta.dueDate && (
                                <>
                                  <span>·</span>
                                  <span>Due {formatShortDate(meta.dueDate)}</span>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.taskName} from priorities`}
                        onClick={() =>
                          void removePersonalPriority(workspaceId, item.taskId).then(() =>
                            queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                          )
                        }
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-cu-text-muted hover:bg-cu-surface hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* PERSONAL LIST */}
        {tab === "personal-list" && (
          <section className="space-y-4" data-testid="my-tasks-personal-list-panel">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cu-border bg-cu-surface p-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Lock className="h-4 w-4" />
                </span>
                <div>
                  <h1 className="text-sm font-semibold text-cu-text">Private Personal List</h1>
                  <p className="text-xs text-cu-text-muted">
                    Protected by owner-only row-level security — only you can view or edit these tasks.
                  </p>
                </div>
              </div>
              {personalListQuery.isError && (
                <span className="text-xs text-red-500">
                  {personalListQuery.error instanceof Error
                    ? personalListQuery.error.message
                    : "Could not initialize Personal List."}
                </span>
              )}
            </div>

            <ContainerTasksViews
              tasks={personalTasks}
              view={viewMode}
              onChangeView={setViewMode}
              defaultListId={personalListQuery.data}
              onTasksChanged={() => void refreshAll()}
              emptyLabel="Your private Personal List is empty. Add your first personal task above."
            />
          </section>
        )}

        {/* ASSIGNED COMMENTS */}
        {tab === "comments" && (
          <section className="space-y-4" data-testid="my-tasks-comments-panel">
            <div>
              <h1 className="text-lg font-semibold text-cu-text">Assigned Comments</h1>
              <p className="text-xs text-cu-text-muted">
                Action items from task discussions assigned directly to you.
              </p>
            </div>

            {assignedComments.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-cu-border bg-cu-surface/50 px-6 py-12 text-center">
                <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-cu-accent-soft text-cu-accent-text">
                  <MessageSquare className="h-5 w-5" />
                </span>
                <p className="text-sm font-semibold text-cu-text">No assigned comments</p>
                <p className="mt-1 max-w-sm text-xs text-cu-text-muted">
                  When teammates assign a comment to you on any task, it will show up here for one-click resolution.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-page shadow-cu-1">
                {assignedComments.map((c) => {
                  const isResolved = Boolean(c.resolvedAt);
                  return (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs hover:bg-cu-hover/40"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/t/${c.taskId}#comment-${c.id}`}
                            className="font-semibold text-cu-accent-text hover:underline"
                          >
                            {formatEntityTitle(c.taskName, "Task")}
                          </Link>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              isResolved
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {isResolved ? "Resolved" : "Open"}
                          </span>
                        </div>
                        <p className="text-cu-text">{c.body || "Comment"}</p>
                        <p className="text-[11px] text-cu-text-muted">
                          {new Date(c.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void setAssignedCommentResolved(c.id, !isResolved)
                            .then(() => {
                              toast.success(isResolved ? "Comment reopened" : "Comment resolved");
                              return queryClient.invalidateQueries({
                                queryKey: ["assignedComments", workspaceId],
                              });
                            })
                            .catch((caught) =>
                              setError(
                                caught instanceof Error ? caught.message : "Could not update comment."
                              )
                            )
                        }
                        className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                          isResolved
                            ? "border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                            : "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        {isResolved ? "Reopen" : "Resolve"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* REMINDERS */}
        {tab === "reminders" && (
          <section className="space-y-4" data-testid="my-tasks-reminders-panel">
            <div>
              <h1 className="text-lg font-semibold text-cu-text">Reminders</h1>
              <p className="text-xs text-cu-text-muted">
                Lightweight follow-ups and personal reminders synced to your Home workspace.
              </p>
            </div>

            <form
              onSubmit={handleCreateReminder}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-cu-border bg-cu-surface p-3"
            >
              <input
                value={reminderTitle}
                onChange={(e) => setReminderTitle(e.target.value)}
                placeholder="Remind me to..."
                aria-label="Reminder title"
                className="h-8 min-w-[220px] flex-1 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
                required
              />
              <input
                type="datetime-local"
                aria-label="Remind at"
                value={reminderDate}
                onChange={(e) => setReminderDate(e.target.value)}
                className="h-8 rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              />
              <button
                type="submit"
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Reminder
              </button>
            </form>

            {reminders.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-cu-border bg-cu-surface/50 px-6 py-12 text-center">
                <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-cu-accent-soft text-cu-accent-text">
                  <Bell className="h-5 w-5" />
                </span>
                <p className="text-sm font-semibold text-cu-text">No reminders yet</p>
                <p className="mt-1 max-w-sm text-xs text-cu-text-muted">
                  Add a quick reminder above to keep personal follow-ups separate from your team Lists.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-page shadow-cu-1">
                {reminders.map((rem) => {
                  const done = Boolean(rem.completedAt);
                  return (
                    <div
                      key={rem.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-cu-hover/40"
                    >
                      <div className="min-w-0 flex-1">
                        <p className={`font-medium ${done ? "line-through text-cu-text-muted" : "text-cu-text"}`}>
                          {rem.title}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-cu-text-muted">
                          <span>{rem.remindAt ? new Date(rem.remindAt).toLocaleString() : "Scheduled"}</span>
                          {rem.taskId && (
                            <Link
                              href={`/t/${rem.taskId}`}
                              className="text-cu-accent-text hover:underline"
                            >
                              Open linked task
                            </Link>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void updateReminder(rem.id, {
                              completedAt: done ? null : new Date().toISOString(),
                            }).then(() =>
                              queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] })
                            )
                          }
                          className="rounded-md border border-cu-border bg-cu-surface px-2.5 py-1 text-[11px] font-medium text-cu-text hover:bg-cu-hover"
                        >
                          {done ? "Reopen" : "Complete"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void updateReminder(rem.id, {
                              snoozedUntil: new Date(Date.now() + 86400_000).toISOString(),
                            }).then(() => {
                              toast.success("Snoozed for 24 hours");
                              return queryClient.invalidateQueries({
                                queryKey: ["reminders", workspaceId],
                              });
                            })
                          }
                          className="rounded-md border border-cu-border bg-cu-surface px-2.5 py-1 text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover"
                        >
                          Snooze 1d
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete reminder ${rem.title}`}
                          onClick={() =>
                            void deleteReminder(rem.id, rem.attachmentPath).then(() =>
                              queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] })
                            )
                          }
                          className="rounded-md p-1.5 text-cu-text-muted hover:bg-cu-surface hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Quick Task Detail Modal */}
      <CuDialog
        open={Boolean(activeTaskModal)}
        onOpenChange={(open) => {
          if (!open) setActiveTaskModal(null);
        }}
        title={activeTaskModal?.taskName || "Task Details"}
        description={
          activeTaskModal
            ? `${activeTaskModal.spaceName ? `${activeTaskModal.spaceName} / ` : ""}${activeTaskModal.listName || "List"}`
            : undefined
        }
        contentClassName="max-w-lg"
      >
        {activeTaskModal && (
          <div className="space-y-4 p-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-cu-text-muted">Status</span>
                <select
                  value={normalizeStatusKey(activeTaskModal.status)}
                  onChange={(e) =>
                    void handleTaskPatch(activeTaskModal.id, { status: e.target.value })
                  }
                  className="h-8 w-full rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-cu-text-muted">Priority</span>
                <select
                  value={(activeTaskModal.priority || "").toLowerCase()}
                  onChange={(e) =>
                    void handleTaskPatch(activeTaskModal.id, {
                      priority: e.target.value || null,
                    })
                  }
                  className="h-8 w-full rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
                >
                  <option value="">No Priority</option>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="normal">Normal</option>
                  <option value="low">Low</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-cu-text-muted">Due Date</span>
                <input
                  type="date"
                  value={activeTaskModal.dueDate ? activeTaskModal.dueDate.slice(0, 10) : ""}
                  onChange={(e) =>
                    void handleTaskPatch(activeTaskModal.id, {
                      due_date: e.target.value ? `${e.target.value}T17:00:00.000Z` : null,
                    })
                  }
                  className="h-8 w-full rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
                />
              </label>
            </div>

            {activeTaskModal.description ? (
              <div className="rounded-lg border border-cu-border bg-cu-surface/60 p-3 text-cu-text-secondary whitespace-pre-wrap">
                {activeTaskModal.description}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-cu-border p-3 text-cu-text-muted">
                No description yet. Open the full task view to add rich notes, checklists, or attachments.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-cu-border pt-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleTogglePinLineUp(activeTaskModal.id)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-cu-border bg-cu-surface px-2.5 font-medium text-cu-text hover:bg-cu-hover"
                >
                  <Flame className="h-3.5 w-3.5 text-amber-500" />
                  {priorityIdSet.has(activeTaskModal.id) ? "In LineUp" : "Pin to LineUp"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSoftDeleteTask(activeTaskModal)}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-cu-border px-2.5 font-medium text-red-500 hover:bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Move to Trash
                </button>
              </div>
              <Link
                href={`/t/${activeTaskModal.id}`}
                onClick={() => setActiveTaskModal(null)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-cu-accent px-3 font-semibold text-white hover:bg-cu-accent-hover"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Open Full Task
              </Link>
            </div>
          </div>
        )}
      </CuDialog>
    </div>
  );
}
