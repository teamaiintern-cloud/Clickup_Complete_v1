"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
  Bell,
  Calendar,
  Check,
  Flame,
  GripVertical,
  Lock,
  MessageSquare,
  NotebookPen,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { getFavorites } from "@/lib/supabase/hierarchy";
import { listMyWork } from "@/lib/supabase/homeCards";
import { loadNotepad, saveNotepad } from "@/lib/supabase/docs";
import {
  listAssignedComments,
  setAssignedCommentResolved,
} from "@/lib/supabase/shell";
import {
  HOME_CARDS,
  type ExtendedHomeCardKey,
  type HomeCardKey,
  type HomeConfig,
  deleteReminder,
  downloadReminderAttachment,
  ensurePersonalList,
  listHomeCardOrder,
  listPersonalPriorities,
  listReminders,
  loadHomeConfig,
  removePersonalPriority,
  saveHomeCardOrder,
  saveHomeConfig,
  savePersonalPriorityOrder,
  updateReminder,
} from "@/lib/supabase/productivity";
import { createClient } from "@/lib/supabase/client";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { favoriteHref, reminderIsHidden } from "@/lib/views/viewState";
import { formatEntityTitle, formatEnumLabel } from "@/lib/formatLabels";
import RecentsCard from "@/features/home/RecentsCard";
import MyWorkContent from "@/features/home/MyWorkContent";
import AssignedContent from "@/features/home/AssignedContent";
import CardContainer from "@/features/home/Components/CardContainer";

const ALL_HOME_CARDS: Array<{
  key: ExtendedHomeCardKey;
  label: string;
  description: string;
}> = [
  { key: "recents", label: "Recents", description: "Recently opened tasks, lists, and docs" },
  { key: "my-work", label: "My Work", description: "Tabbed To Do, Done, and Delegated tasks" },
  { key: "agenda", label: "Agenda", description: "Today, Tomorrow, and This Week schedule" },
  { key: "assigned", label: "Assigned to Me", description: "Active tasks assigned directly to you" },
  { key: "priorities", label: "LineUp", description: "Your pinned personal priority lineup" },
  { key: "assigned-comments", label: "Assigned Comments", description: "Unresolved comments needing your reply" },
  { key: "personal-list", label: "Personal List", description: "Private owner-only task list" },
  { key: "notepad", label: "Personal Notepad", description: "Quick scratchpad synced to your workspace" },
  { key: "favorites", label: "Favorites", description: "Starred spaces, lists, and tasks" },
  { key: "reminders", label: "Reminders", description: "Scheduled reminders and follow-ups" },
];

const DEFAULT_EXTENDED_ORDER: ExtendedHomeCardKey[] = ALL_HOME_CARDS.map((c) => c.key);
const DB_CARD_SET = new Set<string>(HOME_CARDS);

type AgendaWindow = "today" | "tomorrow" | "week";

export default function HomeBoard({
  manageOpen,
  onManageOpenChange,
}: {
  manageOpen: boolean;
  onManageOpenChange: (open: boolean) => void;
}) {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();
  const { userId } = useCurrentAuthUser();

  const orderQuery = useQuery({
    queryKey: ["homeOrder", workspaceId],
    queryFn: () => listHomeCardOrder(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const configQuery = useQuery({
    queryKey: ["homeConfig", workspaceId],
    queryFn: () => loadHomeConfig(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const [keys, setKeys] = useState<ExtendedHomeCardKey[]>(DEFAULT_EXTENDED_ORDER);
  const [hiddenCards, setHiddenCards] = useState<ExtendedHomeCardKey[]>([]);
  const [density, setDensity] = useState<"cozy" | "compact">("cozy");
  const [draggingCard, setDraggingCard] = useState<ExtendedHomeCardKey | null>(null);
  const [agendaWindow, setAgendaWindow] = useState<AgendaWindow>("today");
  const [personalQuickTitle, setPersonalQuickTitle] = useState("");
  const [notepadDraft, setNotepadDraft] = useState("");
  const [notepadDirty, setNotepadDirty] = useState(false);

  useEffect(() => {
    const cfg = configQuery.data;
    if (cfg) {
      setHiddenCards(cfg.hidden);
      setDensity(cfg.density);
      if (cfg.cardOrder && cfg.cardOrder.length > 0) {
        const merged = Array.from(
          new Set<ExtendedHomeCardKey>([...cfg.cardOrder, ...DEFAULT_EXTENDED_ORDER])
        );
        setKeys(merged);
        return;
      }
    }
    if (orderQuery.data) {
      const merged = Array.from(
        new Set<ExtendedHomeCardKey>([...orderQuery.data, "notepad", ...DEFAULT_EXTENDED_ORDER])
      );
      setKeys(merged);
    }
  }, [orderQuery.data, configQuery.data]);

  const favorites = useQuery({
    queryKey: ["homeFavorites", workspaceId],
    queryFn: () => getFavorites(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const work = useQuery({
    queryKey: ["myWork", workspaceId],
    queryFn: () => listMyWork(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const priorities = useQuery({
    queryKey: ["personalPriorities", workspaceId],
    queryFn: () => listPersonalPriorities(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const readableTasks = useQuery({
    queryKey: ["readableTasks", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("tasks")
        .select("id, task_name, lists!tasks_list_id_fkey!inner(spaces!inner(workspace_id))")
        .eq("lists.spaces.workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(40);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(workspaceId),
  });
  const personalList = useQuery({
    queryKey: ["personalList", workspaceId],
    queryFn: () => ensurePersonalList(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const personalTasks = useQuery({
    queryKey: ["personalListTasks", personalList.data],
    queryFn: async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("tasks")
        .select("id, task_name, status")
        .eq("list_id", personalList.data)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: Boolean(personalList.data),
  });
  const assignedComments = useQuery({
    queryKey: ["assignedComments", workspaceId],
    queryFn: () => listAssignedComments(workspaceId),
    enabled: Boolean(workspaceId && userId),
  });
  const reminders = useQuery({
    queryKey: ["reminders", workspaceId],
    queryFn: () => listReminders(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const notepadQuery = useQuery({
    queryKey: ["homeNotepad", workspaceId],
    queryFn: () => loadNotepad(workspaceId),
    enabled: Boolean(workspaceId),
  });

  useEffect(() => {
    if (notepadQuery.data !== undefined && !notepadDirty) {
      setNotepadDraft(notepadQuery.data);
    }
  }, [notepadQuery.data, notepadDirty]);

  const persistLayout = async (
    nextOrder: ExtendedHomeCardKey[],
    nextHidden: ExtendedHomeCardKey[],
    nextDensity: "cozy" | "compact"
  ) => {
    setKeys(nextOrder);
    setHiddenCards(nextHidden);
    setDensity(nextDensity);
    const dbOrder = nextOrder.filter((k): k is HomeCardKey => DB_CARD_SET.has(k));
    const nextConfig: HomeConfig = {
      hidden: nextHidden,
      density: nextDensity,
      cardOrder: nextOrder,
    };
    await Promise.all([
      saveHomeCardOrder(workspaceId, dbOrder),
      saveHomeConfig(workspaceId, nextConfig),
    ]);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["homeOrder", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["homeConfig", workspaceId] }),
    ]);
  };

  const move = async (key: ExtendedHomeCardKey, direction: -1 | 1) => {
    const index = keys.indexOf(key);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= keys.length) return;
    const copy = [...keys];
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    await persistLayout(copy, hiddenCards, density);
  };

  const toggleCardVisibility = async (key: ExtendedHomeCardKey) => {
    const nextHidden = hiddenCards.includes(key)
      ? hiddenCards.filter((k) => k !== key)
      : [...hiddenCards, key];
    await persistLayout(keys, nextHidden, density);
  };

  const dropCard = async (targetKey: ExtendedHomeCardKey) => {
    if (!draggingCard || draggingCard === targetKey) {
      setDraggingCard(null);
      return;
    }
    const fromIdx = keys.indexOf(draggingCard);
    const toIdx = keys.indexOf(targetKey);
    setDraggingCard(null);
    if (fromIdx < 0 || toIdx < 0) return;
    const copy = [...keys];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    await persistLayout(copy, hiddenCards, density);
  };

  const handlePersonalQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = personalQuickTitle.trim();
    if (!title || !personalList.data || !userId) return;
    const supabase = createClient();
    const { error } = await supabase.from("tasks").insert({
      list_id: personalList.data,
      creator_id: userId,
      task_name: title,
      status: "todo",
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    setPersonalQuickTitle("");
    toast.success("Added to Personal List");
    await queryClient.invalidateQueries({ queryKey: ["personalListTasks", personalList.data] });
  };

  const handleSaveNotepad = async () => {
    if (!workspaceId) return;
    try {
      await saveNotepad(workspaceId, notepadDraft);
      setNotepadDirty(false);
      toast.success("Notepad saved");
      await queryClient.invalidateQueries({ queryKey: ["homeNotepad", workspaceId] });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not save notepad.");
    }
  };

  const agendaTasks = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const tomorrowIso = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const weekEndIso = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
    const pool = [...(work.data?.overdue ?? []), ...(work.data?.today ?? []), ...(work.data?.upcoming ?? [])];
    if (agendaWindow === "today") {
      return pool.filter((t) => (t.dueDate ?? "").slice(0, 10) <= todayIso);
    }
    if (agendaWindow === "tomorrow") {
      return pool.filter((t) => (t.dueDate ?? "").slice(0, 10) === tomorrowIso);
    }
    return pool.filter((t) => {
      const d = (t.dueDate ?? "").slice(0, 10);
      return d >= todayIso && d <= weekEndIso;
    });
  }, [work.data, agendaWindow]);

  const hiddenSet = useMemo(() => new Set(hiddenCards), [hiddenCards]);
  const visibleKeys = useMemo(() => keys.filter((k) => !hiddenSet.has(k)), [keys, hiddenSet]);
  const isCompact = density === "compact";

  const renderCard = (key: ExtendedHomeCardKey) => {
    if (key === "recents") return <RecentsCard compact={isCompact} />;
    if (key === "my-work") return <MyWorkContent compact={isCompact} />;
    if (key === "assigned") return <AssignedContent compact={isCompact} />;

    if (key === "agenda") {
      return (
        <CardContainer
          title="Agenda"
          icon={<Calendar className="h-3.5 w-3.5" />}
          iconBg="bg-sky-500/12 text-sky-600 dark:text-sky-400"
          badge={agendaTasks.length}
          height="340px"
          compact={isCompact}
        >
          <div className="flex items-center justify-between border-b border-cu-border/60 px-3 py-1.5">
            <div className="flex items-center gap-1">
              {(
                [
                  ["today", "Today"],
                  ["tomorrow", "Tomorrow"],
                  ["week", "This Week"],
                ] as const
              ).map(([w, lbl]) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setAgendaWindow(w)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    agendaWindow === w
                      ? "bg-cu-accent-soft text-cu-accent-text"
                      : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("cu:quick-create", { detail: "Task" }))
              }
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-cu-accent-text hover:bg-cu-accent-soft"
            >
              <Plus className="h-3 w-3" /> Add
            </button>
          </div>
          <div className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${isCompact ? "max-h-[180px]" : "max-h-[245px]"}`}>
            {agendaTasks.length === 0 ? (
              <div className="flex h-full min-h-[150px] flex-col items-center justify-center px-4 text-center">
                <Calendar className="mb-2 h-5 w-5 text-cu-text-muted" />
                <p className="text-xs font-medium text-cu-text">Clear schedule</p>
                <p className="mt-0.5 text-[11px] text-cu-text-muted">
                  No tasks scheduled for {agendaWindow === "today" ? "today" : agendaWindow === "tomorrow" ? "tomorrow" : "this week"}.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {agendaTasks.slice(0, 10).map((task) => {
                  const todayIso = new Date().toISOString().slice(0, 10);
                  const isOverdue = Boolean(task.dueDate) && (task.dueDate ?? "").slice(0, 10) < todayIso;
                  return (
                    <Link
                      key={task.id}
                      href={`/t/${task.id}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-cu-border/70 bg-cu-surface/40 px-3 py-2 text-xs hover:border-cu-accent/50 hover:bg-cu-hover transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-cu-text">{task.taskName}</p>
                        {task.listName && (
                          <p className="truncate text-[10px] text-cu-text-muted">{task.listName}</p>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isOverdue
                            ? "bg-red-500/15 text-red-600 dark:text-red-400"
                            : "bg-cu-accent-soft text-cu-accent-text"
                        }`}
                      >
                        {task.dueDate ? task.dueDate.slice(0, 10) : "Unscheduled"}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </CardContainer>
      );
    }

    if (key === "priorities") {
      const existingIds = new Set((priorities.data ?? []).map((row) => row.taskId));
      const availableTasks = (readableTasks.data ?? []).filter(
        (task) => !existingIds.has(String(task.id))
      );
      return (
        <CardContainer
          title="LineUp"
          subtitle="Top priorities"
          icon={<Flame className="h-3.5 w-3.5" />}
          iconBg="bg-amber-500/15 text-amber-600 dark:text-amber-400"
          badge={(priorities.data ?? []).length}
          height="320px"
          compact={isCompact}
        >
          <div className={`flex-1 overflow-y-auto p-2.5 custom-scrollbar ${isCompact ? "max-h-[190px]" : "max-h-[260px]"}`}>
            <form
              className="mb-2 flex gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                const selected = new FormData(event.currentTarget).get("task");
                if (!selected) return;
                const ids = Array.from(
                  new Set([...(priorities.data ?? []).map((row) => row.taskId), String(selected)])
                );
                void savePersonalPriorityOrder(workspaceId, ids).then(() =>
                  queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                );
              }}
            >
              <select
                name="task"
                data-testid="priority-task"
                aria-label="Task for priorities"
                className="h-7 min-w-0 flex-1 rounded-md border border-cu-border bg-cu-surface px-2 text-xs text-cu-text"
              >
                {availableTasks.length === 0 ? (
                  <option value="">All tasks added</option>
                ) : (
                  availableTasks.map((task) => (
                    <option key={String(task.id)} value={String(task.id)}>
                      {formatEntityTitle(String(task.task_name), "Untitled Task")}
                    </option>
                  ))
                )}
              </select>
              <button
                type="submit"
                data-testid="priority-add"
                disabled={availableTasks.length === 0}
                className="rounded-md bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                Add
              </button>
            </form>

            {(priorities.data ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-cu-text-muted">
                Pin your most important tasks here to build today&apos;s focus lineup.
              </p>
            ) : (
              <div className="space-y-1">
                {(priorities.data ?? []).map((item, index) => (
                  <div
                    key={item.taskId}
                    draggable
                    onDragStart={(event) => {
                      event.stopPropagation();
                      event.dataTransfer.setData("text/priority-index", String(index));
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const raw = event.dataTransfer.getData("text/priority-index");
                      if (!raw) return;
                      const from = Number(raw);
                      const ids = (priorities.data ?? []).map((row) => row.taskId);
                      const [moved] = ids.splice(from, 1);
                      ids.splice(index, 0, moved);
                      void savePersonalPriorityOrder(workspaceId, ids).then(() =>
                        queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                      );
                    }}
                    className="flex items-center justify-between gap-2 rounded-lg border border-cu-border/60 bg-cu-surface/40 px-2.5 py-1.5 text-xs hover:bg-cu-hover"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cu-accent-soft text-[10px] font-bold text-cu-accent-text">
                        {index + 1}
                      </span>
                      <Link
                        href={`/t/${item.taskId}`}
                        className="truncate font-medium text-cu-text hover:text-cu-accent-text"
                      >
                        {item.taskName}
                      </Link>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${item.taskName}`}
                      onClick={() =>
                        void removePersonalPriority(workspaceId, item.taskId).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["personalPriorities", workspaceId] })
                        )
                      }
                      className="shrink-0 rounded p-0.5 text-cu-text-muted hover:bg-cu-surface hover:text-red-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContainer>
      );
    }

    if (key === "assigned-comments") {
      const openComments = (assignedComments.data ?? []).filter((c) => !c.resolvedAt);
      return (
        <CardContainer
          title="Assigned Comments"
          icon={<MessageSquare className="h-3.5 w-3.5" />}
          iconBg="bg-violet-500/12 text-violet-600 dark:text-violet-400"
          badge={openComments.length}
          height="300px"
          compact={isCompact}
        >
          <div className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${isCompact ? "max-h-[180px]" : "max-h-[240px]"}`}>
            {openComments.length === 0 ? (
              <div className="flex h-full min-h-[150px] flex-col items-center justify-center px-4 text-center">
                <MessageSquare className="mb-2 h-5 w-5 text-cu-text-muted" />
                <p className="text-xs font-medium text-cu-text">All comments resolved</p>
                <p className="mt-0.5 text-[11px] text-cu-text-muted">
                  Comments assigned to you will show up here.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {openComments.slice(0, 8).map((c) => (
                  <div
                    key={c.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-cu-border/70 bg-cu-surface/40 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/t/${c.taskId}#comment-${c.id}`}
                        className="block truncate font-semibold text-cu-accent-text hover:underline"
                      >
                        {formatEntityTitle(c.taskName, "Task")}
                      </Link>
                      <p className="mt-0.5 line-clamp-2 text-cu-text">{c.body}</p>
                    </div>
                    <button
                      type="button"
                      title="Resolve comment"
                      onClick={() =>
                        void setAssignedCommentResolved(c.id, true).then(() => {
                          toast.success("Comment resolved");
                          return queryClient.invalidateQueries({
                            queryKey: ["assignedComments", workspaceId],
                          });
                        })
                      }
                      className="shrink-0 inline-flex h-6 items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
                    >
                      <Check className="h-3 w-3" /> Resolve
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContainer>
      );
    }

    if (key === "personal-list") {
      const items = personalTasks.data ?? [];
      return (
        <CardContainer
          title="Personal List"
          subtitle="Private to you"
          icon={<Lock className="h-3.5 w-3.5" />}
          iconBg="bg-amber-500/12 text-amber-600 dark:text-amber-400"
          badge={items.length}
          height="300px"
          compact={isCompact}
        >
          <div className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${isCompact ? "max-h-[150px]" : "max-h-[195px]"}`}>
            {items.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-cu-text-muted">
                Your private list is empty. Add a quick personal item below.
              </p>
            ) : (
              <div className="space-y-0.5">
                {items.slice(0, 8).map((task) => (
                  <Link
                    key={String(task.id)}
                    href={`/t/${task.id}`}
                    className="block truncate rounded-lg px-2.5 py-1.5 text-xs font-medium text-cu-text hover:bg-cu-hover"
                  >
                    {formatEntityTitle(String(task.task_name), "Personal Task")}
                  </Link>
                ))}
              </div>
            )}
          </div>
          <form
            onSubmit={handlePersonalQuickAdd}
            className="flex items-center gap-1.5 border-t border-cu-border/70 bg-cu-surface/40 px-3 py-2"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
            <input
              value={personalQuickTitle}
              onChange={(e) => setPersonalQuickTitle(e.target.value)}
              placeholder="Add private task..."
              aria-label="Add private personal task"
              className="h-6 min-w-0 flex-1 bg-transparent text-xs text-cu-text placeholder:text-cu-text-muted focus:outline-none"
            />
            {personalQuickTitle.trim() && (
              <button
                type="submit"
                className="rounded-md bg-cu-accent px-2 py-0.5 text-[11px] font-semibold text-white"
              >
                Add
              </button>
            )}
          </form>
        </CardContainer>
      );
    }

    if (key === "notepad") {
      return (
        <CardContainer
          title="Personal Notepad"
          subtitle="Auto-synced scratchpad"
          icon={<NotebookPen className="h-3.5 w-3.5" />}
          iconBg="bg-pink-500/12 text-pink-600 dark:text-pink-400"
          height="300px"
          compact={isCompact}
          headerAction={
            notepadDirty ? (
              <button
                type="button"
                onClick={() => void handleSaveNotepad()}
                className="rounded-md bg-cu-accent px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-cu-accent-hover"
              >
                Save
              </button>
            ) : null
          }
        >
          <div className="flex flex-1 flex-col p-3">
            <textarea
              value={notepadDraft}
              onChange={(e) => {
                setNotepadDraft(e.target.value);
                setNotepadDirty(true);
              }}
              onBlur={() => {
                if (notepadDirty) void handleSaveNotepad();
              }}
              placeholder="Jot down quick meeting notes, daily checklist items, or ideas..."
              aria-label="Personal notepad"
              className="min-h-[180px] w-full flex-1 resize-none rounded-lg border border-cu-border/70 bg-cu-surface/40 p-2.5 text-xs leading-relaxed text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:bg-cu-page focus:outline-none"
            />
          </div>
        </CardContainer>
      );
    }

    if (key === "favorites") {
      const items = favorites.data ?? [];
      return (
        <CardContainer
          title="Favorites"
          icon={<Star className="h-3.5 w-3.5" />}
          iconBg="bg-yellow-500/15 text-yellow-600 dark:text-yellow-400"
          badge={items.length}
          height="280px"
          compact={isCompact}
        >
          <div className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${isCompact ? "max-h-[160px]" : "max-h-[220px]"}`}>
            {items.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-cu-text-muted">
                Star Spaces, Lists, or Tasks to pin them here.
              </p>
            ) : (
              <div className="space-y-0.5">
                {items.slice(0, 8).map((item) => (
                  <Link
                    key={item.id}
                    href={favoriteHref(workspaceId, item.entityType, item.entityId)}
                    className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs text-cu-text hover:bg-cu-hover"
                  >
                    <span className="truncate font-medium">
                      {formatEntityTitle(item.label, formatEnumLabel(item.entityType, "Favorite"))}
                    </span>
                    <span className="shrink-0 rounded-full bg-cu-surface px-2 py-0.5 text-[10px] text-cu-text-muted border border-cu-border">
                      {formatEnumLabel(item.entityType, "Item")}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </CardContainer>
      );
    }

    // Reminders
    const visibleReminders = (reminders.data ?? []).filter(
      (item) => !reminderIsHidden(item.snoozedUntil, new Date().toISOString())
    );
    return (
      <CardContainer
        title="Reminders"
        icon={<Bell className="h-3.5 w-3.5" />}
        iconBg="bg-rose-500/12 text-rose-600 dark:text-rose-400"
        badge={visibleReminders.length}
        height="280px"
        compact={isCompact}
      >
        <div
          data-testid="reminders-card"
          className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${isCompact ? "max-h-[170px]" : "max-h-[220px]"}`}
        >
          {visibleReminders.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-cu-text-muted">
              No active reminders.
            </p>
          ) : (
            <div className="space-y-1.5">
              {visibleReminders.map((item) => (
                <div
                  key={item.id}
                  data-testid="reminder-item"
                  className="rounded-lg border border-cu-border/70 bg-cu-surface/40 px-3 py-2 text-xs text-cu-text"
                >
                  <p className="font-medium">
                    {item.completedAt ? "Done · " : ""}
                    {item.title}
                  </p>
                  <p className="text-[11px] text-cu-text-muted">
                    {item.remindAt ? item.remindAt.slice(0, 16).replace("T", " ") : ""}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                    {item.taskId ? (
                      <Link
                        data-testid="reminder-link"
                        href={
                          item.commentId
                            ? `/t/${item.taskId}#comment-${item.commentId}`
                            : `/t/${item.taskId}`
                        }
                        className="text-cu-accent-text hover:underline"
                      >
                        {item.commentId ? "Linked comment" : "Linked task"}
                      </Link>
                    ) : null}
                    {item.attachmentPath ? (
                      <button
                        type="button"
                        data-testid="reminder-attachment"
                        className="text-cu-accent-text hover:underline"
                        onClick={() => void downloadReminderAttachment(item)}
                      >
                        {item.attachmentName}
                      </button>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                    <button
                      type="button"
                      data-testid="reminder-complete"
                      className="rounded border border-cu-border bg-cu-page px-2 py-0.5 hover:bg-cu-hover"
                      onClick={() =>
                        void updateReminder(item.id, {
                          completedAt: new Date().toISOString(),
                        }).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] })
                        )
                      }
                    >
                      Complete
                    </button>
                    <button
                      type="button"
                      className="rounded border border-cu-border bg-cu-page px-2 py-0.5 hover:bg-cu-hover"
                      onClick={() =>
                        void updateReminder(item.id, {
                          snoozedUntil: new Date(Date.now() + 86400000).toISOString(),
                        }).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] })
                        )
                      }
                    >
                      Snooze
                    </button>
                    <button
                      type="button"
                      className="rounded border border-cu-border bg-cu-page px-2 py-0.5 hover:bg-cu-hover"
                      onClick={() =>
                        void updateReminder(item.id, {
                          remindAt: new Date(Date.now() + 2 * 86400000).toISOString(),
                        }).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] })
                        )
                      }
                    >
                      Reschedule
                    </button>
                    <button
                      type="button"
                      className="rounded border border-cu-border bg-cu-page px-2 py-0.5 text-red-500 hover:bg-red-500/10"
                      onClick={() =>
                        void deleteReminder(item.id, item.attachmentPath).then(() =>
                          queryClient.invalidateQueries({ queryKey: ["reminders", workspaceId] })
                        )
                      }
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContainer>
    );
  };

  return (
    <>
      <div
        className={`mt-5 mb-6 grid grid-cols-1 lg:grid-cols-2 min-w-0 ${
          isCompact ? "gap-3" : "gap-4"
        }`}
      >
        {visibleKeys.map((key) => (
          <div
            key={key}
            draggable
            onDragStart={() => setDraggingCard(key)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void dropCard(key);
            }}
            className={`group/homecard relative min-w-0 transition-opacity ${
              draggingCard === key ? "opacity-60" : ""
            }`}
          >
            <div className="absolute right-10 top-3 z-10 flex items-center gap-1 opacity-0 group-hover/homecard:opacity-100 focus-within:opacity-100 transition-opacity">
              <span
                title="Drag card to reorder"
                className="inline-flex h-5 w-5 cursor-grab items-center justify-center rounded border border-cu-border bg-cu-page text-cu-text-muted"
              >
                <GripVertical className="h-3 w-3" />
              </span>
              <button
                type="button"
                className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[10px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                onClick={() => void move(key, -1)}
                aria-label={`Move ${key} up`}
              >
                Up
              </button>
              <button
                type="button"
                className="rounded border border-cu-border bg-cu-page px-1.5 py-0.5 text-[10px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                onClick={() => void move(key, 1)}
                aria-label={`Move ${key} down`}
              >
                Down
              </button>
            </div>
            {renderCard(key)}
          </div>
        ))}
      </div>

      {/* Manage Cards Slide-Over Drawer */}
      {manageOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          onClick={() => onManageOpenChange(false)}
        >
          <aside
            data-testid="manage-cards-drawer"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-sm flex-col border-l border-cu-border bg-cu-page text-cu-text shadow-cu-5"
          >
            <div className="flex items-center justify-between border-b border-cu-border px-4 py-3.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-cu-accent-text" />
                <div>
                  <h2 className="text-sm font-semibold text-cu-text">Manage Cards</h2>
                  <p className="text-[11px] text-cu-text-muted">
                    Customize your ClickUp Home canvas
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close Manage Cards"
                onClick={() => onManageOpenChange(false)}
                className="rounded-md p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4 custom-scrollbar">
              {/* Grid Density */}
              <div className="rounded-xl border border-cu-border bg-cu-surface/60 p-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-cu-text-muted">
                  Card Density
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {(["cozy", "compact"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void persistLayout(keys, hiddenCards, mode)}
                      className={`h-8 rounded-lg border text-xs font-medium capitalize transition-colors ${
                        density === mode
                          ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                          : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* Card Toggles */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-cu-text-muted">
                  Visible Cards ({visibleKeys.length}/{ALL_HOME_CARDS.length})
                </p>
                {ALL_HOME_CARDS.map((cardMeta) => {
                  const enabled = !hiddenSet.has(cardMeta.key);
                  return (
                    <label
                      key={cardMeta.key}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-cu-border bg-cu-page px-3 py-2.5 hover:bg-cu-hover/50 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-cu-text">{cardMeta.label}</p>
                        <p className="truncate text-[11px] text-cu-text-muted">
                          {cardMeta.description}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => void toggleCardVisibility(cardMeta.key)}
                        className="h-4 w-4 accent-cu-accent"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-cu-border bg-cu-surface px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  void persistLayout(DEFAULT_EXTENDED_ORDER, [], "cozy").then(() =>
                    toast.success("Home layout reset to defaults")
                  );
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-page px-3 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset layout
              </button>
              <button
                type="button"
                onClick={() => onManageOpenChange(false)}
                className="inline-flex h-8 items-center rounded-lg bg-cu-accent px-4 text-xs font-semibold text-white hover:bg-cu-accent-hover"
              >
                Done
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
