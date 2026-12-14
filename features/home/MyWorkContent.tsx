"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Briefcase,
  CheckCircle2,
  Circle,
  Flag,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import CardContainer from "@/features/home/Components/CardContainer";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { createClient } from "@/lib/supabase/client";
import { HomeTask, listMyWork } from "@/lib/supabase/homeCards";
import { formatPriorityLabel } from "@/lib/formatLabels";

type WorkTab = "todo" | "done" | "delegated";

const TODO_BUCKETS: {
  key: "overdue" | "today" | "upcoming" | "unscheduled";
  label: string;
  accent: string;
}[] = [
  { key: "overdue", label: "Overdue", accent: "text-red-600 dark:text-red-400" },
  { key: "today", label: "Today", accent: "text-cu-accent-text" },
  { key: "upcoming", label: "Next", accent: "text-sky-600 dark:text-sky-400" },
  { key: "unscheduled", label: "Unscheduled", accent: "text-cu-text-muted" },
];

function priorityFlagColor(priority: string): string {
  switch ((priority || "").toLowerCase()) {
    case "urgent":
      return "text-red-500";
    case "high":
      return "text-amber-500";
    case "normal":
    case "medium":
      return "text-sky-500";
    default:
      return "text-cu-text-muted";
  }
}

export default function MyWorkContent({ compact = false }: { compact?: boolean }) {
  const params = useParams();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const { userId } = useCurrentAuthUser();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const [activeTab, setActiveTab] = useState<WorkTab>("todo");
  const [quickTitle, setQuickTitle] = useState("");
  const [adding, setAdding] = useState(false);

  const work = useQuery({
    queryKey: ["myWork", workspaceId],
    queryFn: () => listMyWork(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const buckets = work.data;

  const toggleComplete = async (task: HomeTask) => {
    const isDone = ["completed", "done", "closed"].includes(task.status.toLowerCase());
    const supabase = createClient();
    const { error } = await supabase
      .from("tasks")
      .update({ status: isDone ? "todo" : "completed" })
      .eq("id", task.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["myWork", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["assignedToMe", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["myTasksAssigned", workspaceId] }),
    ]);
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || !workspaceId || !userId) return;
    setAdding(true);
    try {
      const supabase = createClient();
      const firstListId =
        buckets?.todo[0]?.listId || buckets?.done[0]?.listId || null;
      let targetListId = firstListId;
      if (!targetListId) {
        const { data: spaces } = await supabase
          .from("spaces")
          .select("id")
          .eq("workspace_id", workspaceId)
          .limit(1);
        const spaceId = spaces?.[0]?.id;
        if (spaceId) {
          const { data: lists } = await supabase
            .from("lists")
            .select("id")
            .eq("space_id", spaceId)
            .is("deleted_at", null)
            .limit(1);
          targetListId = lists?.[0]?.id ?? null;
        }
      }
      if (!targetListId) {
        toast.error("Create a Space and List first.");
        return;
      }
      const { data: created, error } = await supabase
        .from("tasks")
        .insert({
          list_id: targetListId,
          creator_id: userId,
          task_name: title,
          status: "todo",
        })
        .select("id")
        .single();
      if (error || !created) throw new Error(error?.message || "Could not create task.");
      await supabase
        .from("task_assignees")
        .upsert({ task_id: created.id, user_id: userId }, { onConflict: "task_id,user_id", ignoreDuplicates: true });
      setQuickTitle("");
      toast.success(`Added "${title}"`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["myWork", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["assignedToMe", workspaceId] }),
      ]);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not add task.");
    } finally {
      setAdding(false);
    }
  };

  const renderTaskRow = (task: HomeTask) => {
    const isDone = ["completed", "done", "closed"].includes(task.status.toLowerCase());
    return (
      <div
        key={task.id}
        className="group flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-cu-hover transition-colors"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            aria-label={isDone ? `Reopen ${task.taskName}` : `Complete ${task.taskName}`}
            onClick={() => void toggleComplete(task)}
            className="shrink-0 text-cu-text-muted hover:text-cu-accent transition-colors"
          >
            {isDone ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Circle className="h-3.5 w-3.5" />
            )}
          </button>
          <Link
            href={`/t/${task.id}`}
            data-testid="my-work-task"
            className={`truncate font-medium hover:text-cu-accent-text ${
              isDone ? "line-through text-cu-text-muted" : "text-cu-text"
            }`}
          >
            {task.taskName}
          </Link>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[11px] text-cu-text-muted">
          {task.priority ? (
            <span
              title={`Priority: ${formatPriorityLabel(task.priority)}`}
              className={priorityFlagColor(task.priority)}
            >
              <Flag className="h-3 w-3" />
            </span>
          ) : null}
          {task.dueDate ? (
            <span className="rounded bg-cu-surface px-1.5 py-0.5 text-[10px] border border-cu-border">
              {task.dueDate.slice(5, 10)}
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <CardContainer
      title="My Work"
      icon={<Briefcase className="h-3.5 w-3.5" />}
      iconBg="bg-cu-accent-soft text-cu-accent-text"
      badge={buckets?.todo.length ?? 0}
      height="340px"
      compact={compact}
    >
      {/* Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-cu-border/60 px-3 py-1.5">
        <div className="flex items-center gap-1">
          {(
            [
              ["todo", "To Do", buckets?.todo.length ?? 0],
              ["done", "Done", buckets?.done.length ?? 0],
              ["delegated", "Delegated", buckets?.delegated.length ?? 0],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                activeTab === key
                  ? "bg-cu-accent-soft text-cu-accent-text"
                  : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
            >
              <span>{label}</span>
              <span className="text-[10px] opacity-75">{count}</span>
            </button>
          ))}
        </div>
      </div>

      <div
        data-testid="my-work-card"
        className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${compact ? "max-h-[160px]" : "max-h-[210px]"}`}
      >
        {activeTab === "todo" ? (
          (buckets?.todo.length ?? 0) === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-cu-text-muted">
              No open tasks in My Work. Add one below.
            </p>
          ) : (
            <div className="space-y-2.5">
              {TODO_BUCKETS.map((section) => {
                const tasks = buckets?.[section.key] ?? [];
                if (tasks.length === 0) return null;
                return (
                  <section key={section.key}>
                    <div className="mb-1 flex items-center justify-between px-2.5">
                      <span className={`text-[11px] font-semibold ${section.accent}`}>
                        {section.label}
                      </span>
                      <span className="text-[10px] font-medium text-cu-text-muted">
                        {tasks.length}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      {tasks.slice(0, 5).map(renderTaskRow)}
                    </div>
                  </section>
                );
              })}
            </div>
          )
        ) : activeTab === "done" ? (
          (buckets?.done.length ?? 0) === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-cu-text-muted">
              No completed tasks yet.
            </p>
          ) : (
            <div className="space-y-0.5">
              {(buckets?.done ?? []).slice(0, 10).map(renderTaskRow)}
            </div>
          )
        ) : (buckets?.delegated.length ?? 0) === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-cu-text-muted">
            No delegated tasks created for teammates.
          </p>
        ) : (
          <div className="space-y-0.5">
            {(buckets?.delegated ?? []).slice(0, 10).map(renderTaskRow)}
          </div>
        )}
      </div>

      {/* Inline quick-add */}
      <form
        onSubmit={handleQuickAdd}
        className="flex items-center gap-1.5 border-t border-cu-border/70 bg-cu-surface/40 px-3 py-2"
      >
        <Plus className="h-3.5 w-3.5 shrink-0 text-cu-text-muted" />
        <input
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder="Quick add task..."
          aria-label="Quick add task to My Work"
          className="h-6 min-w-0 flex-1 bg-transparent text-xs text-cu-text placeholder:text-cu-text-muted focus:outline-none"
        />
        {quickTitle.trim() && (
          <button
            type="submit"
            disabled={adding}
            className="rounded-md bg-cu-accent px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
          >
            Add
          </button>
        )}
      </form>
    </CardContainer>
  );
}
