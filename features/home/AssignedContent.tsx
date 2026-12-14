"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, CheckSquare, Circle, Flag } from "lucide-react";
import { toast } from "sonner";
import CardContainer from "@/features/home/Components/CardContainer";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { createClient } from "@/lib/supabase/client";
import { HomeTask, listAssignedToMe } from "@/lib/supabase/homeCards";
import { formatPriorityLabel, formatStatusLabel } from "@/lib/formatLabels";

export default function AssignedContent({ compact = false }: { compact?: boolean }) {
  const params = useParams();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const [onlyOpen, setOnlyOpen] = useState(true);

  const assigned = useQuery({
    queryKey: ["assignedToMe", workspaceId],
    queryFn: () => listAssignedToMe(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const allTasks = assigned.data ?? [];
  const tasks = onlyOpen
    ? allTasks.filter((t) => !["completed", "done", "closed"].includes(t.status.toLowerCase()))
    : allTasks;

  const toggleStatus = async (task: HomeTask) => {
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
      queryClient.invalidateQueries({ queryKey: ["assignedToMe", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["myWork", workspaceId] }),
    ]);
  };

  return (
    <CardContainer
      title="Assigned to Me"
      icon={<CheckSquare className="h-3.5 w-3.5" />}
      iconBg="bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
      badge={tasks.length}
      height="340px"
      compact={compact}
      headerAction={
        <button
          type="button"
          onClick={() => setOnlyOpen((v) => !v)}
          className="rounded-md px-2 py-0.5 text-[11px] font-medium text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
        >
          {onlyOpen ? "Open" : "All"}
        </button>
      }
    >
      <div
        data-testid="assigned-card"
        className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${compact ? "max-h-[200px]" : "max-h-[280px]"}`}
      >
        {tasks.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center px-4 text-center">
            <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-cu-surface text-cu-text-muted border border-cu-border">
              <CheckSquare className="h-4 w-4" />
            </span>
            <p className="text-xs font-medium text-cu-text">No tasks assigned to you</p>
            <p className="mt-0.5 text-[11px] text-cu-text-muted">
              Open My Tasks to create or assign work to yourself.
            </p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {tasks.slice(0, 12).map((task) => {
              const isDone = ["completed", "done", "closed"].includes(task.status.toLowerCase());
              return (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-cu-hover transition-colors"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <button
                      type="button"
                      aria-label={isDone ? `Reopen ${task.taskName}` : `Complete ${task.taskName}`}
                      onClick={() => void toggleStatus(task)}
                      className="shrink-0 text-cu-text-muted hover:text-cu-accent"
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Circle className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/t/${task.id}`}
                        data-testid="assigned-task"
                        className={`block truncate font-medium hover:text-cu-accent-text ${
                          isDone ? "line-through text-cu-text-muted" : "text-cu-text"
                        }`}
                      >
                        {task.taskName}
                      </Link>
                      {task.listName && (
                        <span className="block truncate text-[10px] text-cu-text-muted">
                          {task.spaceName ? `${task.spaceName} / ` : ""}
                          {task.listName}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {task.priority ? (
                      <span
                        title={formatPriorityLabel(task.priority)}
                        className={
                          task.priority.toLowerCase() === "urgent"
                            ? "text-red-500"
                            : task.priority.toLowerCase() === "high"
                              ? "text-amber-500"
                              : "text-sky-500"
                        }
                      >
                        <Flag className="h-3 w-3" />
                      </span>
                    ) : null}
                    <span className="rounded-full bg-cu-surface px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary border border-cu-border">
                      {formatStatusLabel(task.status)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </CardContainer>
  );
}
