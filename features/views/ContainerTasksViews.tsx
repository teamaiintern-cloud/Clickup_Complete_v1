"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  Circle,
  Flag,
  Kanban,
  Layers,
  List as ListIcon,
  Plus,
  UserPlus,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  assignUserToTask,
  listWorkspaceProfiles,
  unassignCurrentUserFromTask,
  updateTaskDates,
} from "@/lib/supabase/data";
import { CuBadge } from "@/components/ui/CuBadge";
import { CuPopover } from "@/components/ui/CuPopover";
import { StatusPill } from "@/components/ui/StatusPill";
import { dateInputToIso, isoToDateInput, validateDateRange } from "@/lib/dateHelpers";
import { formatPriorityLabel } from "@/lib/formatLabels";

export interface ContainerTaskAssignee {
  id: string;
  name: string;
  email?: string;
}

export interface ContainerTaskItem {
  id: string;
  customId?: string | null;
  listId: string;
  listName?: string;
  spaceName?: string;
  taskName: string;
  status: string;
  priority: string;
  startDate?: string | null;
  dueDate: string | null;
  assignees?: ContainerTaskAssignee[];
  taskType?: string;
  linkedListIds?: string[];
}

export type ContainerViewMode = "list" | "board" | "calendar";

const STATUS_COLUMNS = [
  { key: "todo", label: "To do", color: "#87909e" },
  { key: "in_progress", label: "In Progress", color: "#1090e0" },
  { key: "completed", label: "Completed", color: "#16a34a" },
] as const;

function priorityColor(priority: string): string {
  switch (priority.toLowerCase()) {
    case "urgent":
      return "text-red-500";
    case "high":
      return "text-amber-500";
    case "normal":
      return "text-sky-500";
    case "low":
      return "text-cu-text-muted";
    default:
      return "text-cu-text-muted/50";
  }
}

export function ContainerTasksViews({
  tasks,
  view,
  onChangeView,
  showSwitcher = true,
  defaultListId,
  workspaceId: workspaceIdProp,
  onTasksChanged,
  emptyLabel = "No tasks here yet.",
  listNameById,
}: {
  tasks: ContainerTaskItem[];
  view: ContainerViewMode;
  onChangeView?: (view: ContainerViewMode) => void;
  showSwitcher?: boolean;
  defaultListId?: string;
  workspaceId?: string;
  onTasksChanged?: () => void;
  emptyLabel?: string;
  listNameById?: Map<string, string>;
}) {
  const params = useParams();
  const queryClient = useQueryClient();
  const workspaceId =
    workspaceIdProp || (typeof params?.id === "string" ? params.id : "");
  const [quickTitle, setQuickTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [monthOffset, setMonthOffset] = useState(0);
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [calendarQuickDate, setCalendarQuickDate] = useState<string | null>(null);
  const [calendarQuickTitle, setCalendarQuickTitle] = useState("");
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);

  const { data: workspaceMembers = [] } = useQuery({
    queryKey: ["workspaceProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const invalidateAllTaskViews = async () => {
    onTasksChanged?.();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["spaceOverview"] }),
      queryClient.invalidateQueries({ queryKey: ["folderView"] }),
      queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
    ]);
  };

  const handleToggleAssignee = async (task: ContainerTaskItem, userId: string) => {
    setUpdatingId(task.id);
    setError("");
    try {
      const assigned = (task.assignees ?? []).some((a) => a.id === userId);
      if (assigned) {
        await unassignCurrentUserFromTask(userId, task.id);
      } else {
        await assignUserToTask(userId, "", "", task.id);
      }
      await invalidateAllTaskViews();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update assignee.");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDateChange = async (
    taskOrId: ContainerTaskItem | string,
    field: "startDate" | "dueDate",
    dateStr: string
  ) => {
    const taskObj =
      typeof taskOrId === "string"
        ? tasks.find((t) => t.id === taskOrId)
        : taskOrId;
    const targetId = typeof taskOrId === "string" ? taskOrId : taskOrId.id;
    const iso = dateInputToIso(dateStr);
    if (taskObj) {
      const nextStart = field === "startDate" ? iso : taskObj.startDate;
      const nextDue = field === "dueDate" ? iso : taskObj.dueDate;
      const rangeCheck = validateDateRange(nextStart, nextDue);
      if (!rangeCheck.valid) {
        setError(rangeCheck.message);
        return;
      }
    }
    setUpdatingId(targetId);
    setError("");
    try {
      await updateTaskDates(targetId, field === "startDate" ? { startDate: iso } : { dueDate: iso });
      await invalidateAllTaskViews();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update date.");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCalendarQuickCreate = async (dateKey: string) => {
    if (!calendarQuickTitle.trim() || !defaultListId) return;
    setCreating(true);
    setError("");
    try {
      const supabase = createClient();
      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes.user?.id;
      if (!userId) throw new Error("Sign in required.");
      const { error: err } = await supabase.from("tasks").insert({
        list_id: defaultListId,
        creator_id: userId,
        task_name: calendarQuickTitle.trim(),
        status: "todo",
        due_date: `${dateKey}T17:00:00.000Z`,
      });
      if (err) throw new Error(err.message);
      setCalendarQuickTitle("");
      setCalendarQuickDate(null);
      await invalidateAllTaskViews();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create task.");
    } finally {
      setCreating(false);
    }
  };

  const renderAssigneePicker = (task: ContainerTaskItem) => {
    const current = task.assignees ?? [];
    const filteredMembers = workspaceMembers.filter((m) => {
      const q = assigneeSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        (m.signUpFullName || "").toLowerCase().includes(q) ||
        (m.signUpEmail || "").toLowerCase().includes(q)
      );
    });
    return (
      <CuPopover
        contentClassName="w-60 p-2"
        onOpenChange={(open) => {
          if (!open) setAssigneeSearch("");
        }}
        trigger={
          <button
            type="button"
            data-testid={`container-task-assignee-${task.id}`}
            title={
              current.length > 0
                ? `Assignees: ${current.map((a) => a.name).join(", ")}`
                : "Assign team members"
            }
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-6 items-center gap-1 rounded-full border border-cu-border bg-cu-surface px-1.5 text-[10px] text-cu-text-secondary hover:border-cu-accent hover:text-cu-text transition-colors"
          >
            {current.length > 0 ? (
              <span className="flex items-center -space-x-1">
                {current.slice(0, 3).map((a) => (
                  <span
                    key={a.id}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-cu-accent text-[9px] font-semibold text-white ring-1 ring-cu-page"
                    title={a.name}
                  >
                    {(a.name || "?").charAt(0).toUpperCase()}
                  </span>
                ))}
                {current.length > 3 && (
                  <span className="pl-1.5 text-[9px] text-cu-text-muted">
                    +{current.length - 3}
                  </span>
                )}
              </span>
            ) : (
              <>
                <UserPlus className="h-3 w-3 text-cu-text-muted" />
                <span className="hidden md:inline">Assign</span>
              </>
            )}
          </button>
        }
      >
        <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
          <input
            value={assigneeSearch}
            onChange={(e) => setAssigneeSearch(e.target.value)}
            placeholder="Search workspace members..."
            className="h-7 w-full rounded border border-cu-border bg-cu-page px-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
          />
          <div className="max-h-48 space-y-0.5 overflow-y-auto">
            {filteredMembers.length === 0 ? (
              <p className="px-2 py-2 text-[11px] text-cu-text-muted">No workspace members found.</p>
            ) : (
              filteredMembers.map((member) => {
                const isAssigned = current.some((a) => a.id === member.id);
                const label = member.signUpFullName || member.signUpEmail || "Member";
                return (
                  <button
                    key={member.id}
                    type="button"
                    data-testid={`container-assignee-option-${member.id}`}
                    disabled={updatingId === task.id}
                    onClick={() => void handleToggleAssignee(task, member.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      isAssigned
                        ? "bg-cu-accent-soft font-medium text-cu-accent-text"
                        : "text-cu-text hover:bg-cu-hover"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cu-accent text-[10px] font-semibold text-white">
                        {label.charAt(0).toUpperCase()}
                      </span>
                      <span className="truncate">{label}</span>
                    </span>
                    {isAssigned && <Check className="h-3.5 w-3.5 shrink-0 text-cu-accent" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </CuPopover>
    );
  };

  const grouped = useMemo(() => {
    return STATUS_COLUMNS.map((col) => ({
      ...col,
      items: tasks.filter((t) => {
        const s = (t.status || "todo").toLowerCase();
        if (col.key === "completed") return s === "completed" || s === "done" || s === "closed";
        if (col.key === "in_progress") return s === "in_progress" || s === "in progress";
        return s !== "completed" && s !== "done" && s !== "closed" && s !== "in_progress" && s !== "in progress";
      }),
    }));
  }, [tasks]);

  const handleStatusChange = async (taskId: string, nextStatus: string) => {
    setUpdatingId(taskId);
    setError("");
    try {
      const supabase = createClient();
      const { error: err } = await supabase
        .from("tasks")
        .update({ status: nextStatus })
        .eq("id", taskId);
      if (err) throw new Error(err.message);
      onTasksChanged?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update status.");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim() || !defaultListId) return;
    setCreating(true);
    setError("");
    try {
      const supabase = createClient();
      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes.user?.id;
      if (!userId) throw new Error("Sign in required.");
      const { error: err } = await supabase.from("tasks").insert({
        list_id: defaultListId,
        creator_id: userId,
        task_name: quickTitle.trim(),
        status: "todo",
      });
      if (err) throw new Error(err.message);
      setQuickTitle("");
      onTasksChanged?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create task.");
    } finally {
      setCreating(false);
    }
  };

  // Calendar grid computation
  const calendarData = useMemo(() => {
    const base = new Date();
    const target = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
    const year = target.getFullYear();
    const month = target.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateKey: string | null; day: number | null; tasks: ContainerTaskItem[] }> = [];
    for (let i = 0; i < firstDay; i += 1) {
      cells.push({ dateKey: null, day: null, tasks: [] });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({
        dateKey: key,
        day: d,
        tasks: tasks.filter((t) => t.dueDate && t.dueDate.slice(0, 10) === key),
      });
    }
    const label = target.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    return { label, cells };
  }, [tasks, monthOffset]);

  return (
    <div className="flex flex-col gap-3">
      {(showSwitcher || defaultListId) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showSwitcher && onChangeView ? (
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
                  data-testid={`container-view-${id}`}
                  onClick={() => onChangeView(id)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
                    view === id
                      ? "bg-cu-page text-cu-text shadow-cu-1"
                      : "text-cu-text-secondary hover:text-cu-text"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          ) : (
            <div />
          )}

          {defaultListId && (
            <form onSubmit={handleQuickAdd} className="flex items-center gap-1.5">
              <input
                data-testid="container-quick-task-input"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Quick add task..."
                className="h-7 w-44 sm:w-56 rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
              <button
                type="submit"
                data-testid="container-quick-task-submit"
                disabled={creating || !quickTitle.trim()}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>
          )}
        </div>
      )}

      {error && (
        <p className="text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}

      {tasks.length === 0 && view !== "calendar" ? (
        <div className="rounded-xl border border-dashed border-cu-border bg-cu-surface/50 px-4 py-8 text-center text-xs text-cu-text-muted">
          {emptyLabel}
        </div>
      ) : null}

      {view === "list" && tasks.length > 0 && (
        <div className="space-y-3" data-testid="container-list-view">
          {grouped
            .filter((g) => g.items.length > 0)
            .map((group) => (
              <section
                key={group.key}
                className="overflow-hidden rounded-xl border border-cu-border bg-cu-page"
              >
                <div className="flex items-center justify-between border-b border-cu-border bg-cu-surface px-3 py-2">
                  <div className="flex items-center gap-2">
                    <StatusPill customLabel={group.label} color={group.color} />
                    <span className="text-[11px] font-medium text-cu-text-muted">
                      {group.items.length}
                    </span>
                  </div>
                </div>
                <div className="divide-y divide-cu-border-subtle">
                  {group.items.map((task) => {
                    const extraLists = (task.linkedListIds ?? []).filter((id) => id !== task.listId);
                    return (
                      <div
                        key={task.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-cu-hover/60 transition-colors"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <button
                            type="button"
                            disabled={updatingId === task.id}
                            title="Cycle status"
                            onClick={() =>
                              void handleStatusChange(
                                task.id,
                                group.key === "completed"
                                  ? "todo"
                                  : group.key === "todo"
                                    ? "in_progress"
                                    : "completed"
                              )
                            }
                            className="shrink-0 text-cu-text-muted hover:text-cu-accent transition-colors"
                          >
                            {group.key === "completed" ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                            ) : (
                              <Circle className="h-4 w-4" style={{ color: group.color }} />
                            )}
                          </button>

                          <Link
                            href={`/t/${task.id}`}
                            className="truncate font-medium text-cu-text hover:text-cu-accent-text"
                          >
                            {task.taskName}
                          </Link>

                          {task.taskType && task.taskType !== "task" && (
                            <CuBadge variant="accent" className="capitalize">
                              {task.taskType}
                            </CuBadge>
                          )}

                          {task.listName && (
                            <span className="hidden sm:inline-flex shrink-0 rounded bg-cu-surface px-1.5 py-0.5 text-[10px] text-cu-text-muted">
                              {task.spaceName ? `${task.spaceName} / ` : ""}
                              {task.listName}
                            </span>
                          )}

                          {extraLists.length > 0 && (
                            <span
                              data-testid="timl-badge"
                              title={extraLists
                                .map((id) => listNameById?.get(id) ?? "Linked list")
                                .join(", ")}
                              className="inline-flex shrink-0 items-center gap-1 rounded bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-cu-accent-text"
                            >
                              <Layers className="h-2.5 w-2.5" />+{extraLists.length}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2 text-[11px] text-cu-text-secondary">
                          {renderAssigneePicker(task)}
                          <label className="inline-flex items-center gap-1 text-[10px] text-cu-text-muted">
                            <span className="hidden lg:inline">Start</span>
                            <input
                              type="date"
                              aria-label={`Start date for ${task.taskName}`}
                              data-testid={`container-task-start-${task.id}`}
                              value={isoToDateInput(task.startDate)}
                              disabled={updatingId === task.id}
                              onChange={(e) =>
                                void handleDateChange(task, "startDate", e.target.value)
                              }
                              className="h-6 rounded border border-cu-border bg-cu-surface px-1 text-[10px] text-cu-text focus:border-cu-accent focus:outline-none"
                            />
                          </label>
                          <label className="inline-flex items-center gap-1 text-[10px] text-cu-text-muted">
                            <span className="hidden lg:inline">Due</span>
                            <input
                              type="date"
                              aria-label={`Due date for ${task.taskName}`}
                              data-testid={`container-task-due-${task.id}`}
                              value={isoToDateInput(task.dueDate)}
                              disabled={updatingId === task.id}
                              onChange={(e) =>
                                void handleDateChange(task, "dueDate", e.target.value)
                              }
                              className="h-6 rounded border border-cu-border bg-cu-surface px-1 text-[10px] text-cu-text focus:border-cu-accent focus:outline-none"
                            />
                          </label>
                          {task.priority && (
                            <span className={`inline-flex items-center gap-1 ${priorityColor(task.priority)}`}>
                              <Flag className="h-3 w-3" />
                              {formatPriorityLabel(task.priority)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
        </div>
      )}

      {view === "board" && tasks.length > 0 && (
        <div className="grid gap-3 md:grid-cols-3" data-testid="container-board-view">
          {grouped.map((col) => (
            <div
              key={col.key}
              className="flex flex-col rounded-xl border border-cu-border bg-cu-surface/60 p-2.5"
            >
              <div className="mb-2 flex items-center justify-between px-1">
                <StatusPill customLabel={col.label} color={col.color} />
                <span className="text-[11px] font-medium text-cu-text-muted">{col.items.length}</span>
              </div>
              <div className="space-y-2">
                {col.items.map((task) => (
                  <div
                    key={task.id}
                    className="rounded-lg border border-cu-border bg-cu-page p-2.5 shadow-cu-1 space-y-2"
                  >
                    <Link
                      href={`/t/${task.id}`}
                      className="block text-xs font-semibold text-cu-text hover:text-cu-accent-text"
                    >
                      {task.taskName}
                    </Link>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        {renderAssigneePicker(task)}
                        <input
                          type="date"
                          aria-label={`Board due date for ${task.taskName}`}
                          value={task.dueDate ? task.dueDate.slice(0, 10) : ""}
                          disabled={updatingId === task.id}
                          onChange={(e) =>
                            void handleDateChange(task.id, "dueDate", e.target.value)
                          }
                          className="h-6 rounded border border-cu-border bg-cu-surface px-1 text-[10px] text-cu-text"
                        />
                      </div>
                      <select
                        aria-label={`Status for ${task.taskName}`}
                        value={col.key}
                        disabled={updatingId === task.id}
                        onChange={(e) => void handleStatusChange(task.id, e.target.value)}
                        className="h-6 rounded border border-cu-border bg-cu-surface px-1 text-[10px] text-cu-text"
                      >
                        <option value="todo">To do</option>
                        <option value="in_progress">In Progress</option>
                        <option value="completed">Completed</option>
                      </select>
                    </div>
                  </div>
                ))}
                {col.items.length === 0 && (
                  <p className="py-4 text-center text-[11px] text-cu-text-muted">No tasks</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {view === "calendar" && (
        <div
          className="rounded-xl border border-cu-border bg-cu-page p-3 space-y-3"
          data-testid="container-calendar-view"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-cu-text">{calendarData.label}</h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMonthOffset((m) => m - 1)}
                className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text hover:bg-cu-hover"
              >
                Prev
              </button>
              <button
                type="button"
                onClick={() => setMonthOffset(0)}
                className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text hover:bg-cu-hover"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setMonthOffset((m) => m + 1)}
                className="h-7 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text hover:bg-cu-hover"
              >
                Next
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase text-cu-text-muted">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day} className="py-1">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarData.cells.map((cell, idx) => (
              <div
                key={cell.dateKey ?? `empty-${idx}`}
                onDragOver={(e) => {
                  if (cell.dateKey) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const droppedId = e.dataTransfer.getData("text/plain") || dragTaskId;
                  if (droppedId && cell.dateKey) {
                    void handleDateChange(droppedId, "dueDate", cell.dateKey);
                  }
                  setDragTaskId(null);
                }}
                className={`min-h-[82px] rounded-md border p-1.5 text-left transition-colors ${
                  cell.day
                    ? "border-cu-border bg-cu-surface/40 hover:border-cu-accent/50"
                    : "border-transparent bg-transparent"
                }`}
              >
                {cell.day && cell.dateKey && (
                  <>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-cu-text-muted">
                        {cell.day}
                      </span>
                      {defaultListId && (
                        <button
                          type="button"
                          title={`Add task due ${cell.dateKey}`}
                          onClick={() => {
                            setCalendarQuickDate(cell.dateKey);
                            setCalendarQuickTitle("");
                          }}
                          className="rounded p-0.5 text-cu-text-muted hover:bg-cu-hover hover:text-cu-accent"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    {calendarQuickDate === cell.dateKey && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (cell.dateKey) void handleCalendarQuickCreate(cell.dateKey);
                        }}
                        className="mb-1 flex items-center gap-1"
                      >
                        <input
                          autoFocus
                          value={calendarQuickTitle}
                          onChange={(e) => setCalendarQuickTitle(e.target.value)}
                          placeholder="New task..."
                          className="h-5 min-w-0 flex-1 rounded border border-cu-accent bg-cu-page px-1 text-[10px] text-cu-text focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setCalendarQuickDate(null)}
                          className="text-cu-text-muted hover:text-cu-text"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </form>
                    )}
                    <div className="space-y-1">
                      {cell.tasks.slice(0, 3).map((t) => (
                        <Link
                          key={t.id}
                          href={`/t/${t.id}`}
                          draggable
                          onDragStart={(e) => {
                            setDragTaskId(t.id);
                            e.dataTransfer.setData("text/plain", t.id);
                          }}
                          className="block truncate rounded bg-cu-accent-soft px-1 py-0.5 text-[10px] font-medium text-cu-accent-text hover:underline"
                        >
                          {t.taskName}
                        </Link>
                      ))}
                      {cell.tasks.length > 3 && (
                        <span className="block text-[9px] text-cu-text-muted">
                          +{cell.tasks.length - 3} more
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
