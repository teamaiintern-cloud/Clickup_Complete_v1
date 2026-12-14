"use client";

import { EditAssignee } from "@/features/tasks/components/EditAssignee";
import { UserInitials } from "@/features/tasks/components/UserInitials";
import { useUpdateTaskForm } from "@/features/tasks/hooks/useUpdateTaskForm";
import { useTaskById } from "@/hooks/useTaskById";
import { Icons } from "@/icons/icons";
import { setTaskAssignees } from "@/lib/supabase/data";
import { useQueryClient } from "@tanstack/react-query";
import { useTaskRouteParams as useParams } from "@/features/tasks/modal/TaskModalContext";
import React, { useState } from "react";
import Skeleton from "@/components/ui/Skeleton";

const Assignees = () => {
  const params = useParams();
  const taskId = params.taskId as string;

  const { data: task, isLoading } = useTaskById(taskId);
  const [openUserList, setOpenUserList] = useState(false);
  const { updateTaskForm } = useUpdateTaskForm();
  const queryClient = useQueryClient();

  const handleClear = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!taskId) return;
    updateTaskForm("assignees", []);
    await setTaskAssignees(taskId, []);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["task", taskId] }),
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["spaceOverview"] }),
      queryClient.invalidateQueries({ queryKey: ["folderOverview"] }),
      queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
    ]);
  };

  return (
    <div className="flex justify-between gap-1">
      <button
        type="button"
        onClick={() => setOpenUserList((prev) => !prev)}
        className="flex h-9 items-center gap-2 font-sans text-sm text-cu-text-secondary hover:text-cu-text"
      >
        <Icons.PersonIcon className="text-[16px] text-cu-text-muted" />
        Assignees
      </button>
      <div
        data-testid="task-detail-assignees"
        className="relative ml-4 flex w-full cursor-pointer flex-row items-center gap-1 rounded-md px-1 hover:bg-cu-hover/60"
        onClick={() => setOpenUserList(true)}
      >
        {isLoading ? (
          <Skeleton width={120} height={26} borderRadius={4} />
        ) : Array.isArray(task?.assignees) && task.assignees.length > 0 ? (
          task.assignees.map((singleAssignee) => (
            <UserInitials key={singleAssignee.id} user={singleAssignee} />
          ))
        ) : (
          <span className="text-xs text-cu-text-muted">Empty</span>
        )}

        {openUserList && (
          <div className="absolute left-0 top-10 z-40">
            <EditAssignee setOpenUserList={setOpenUserList} task={task ?? undefined} />
          </div>
        )}
      </div>
      <button
        type="button"
        title="Clear assignees"
        aria-label="Clear assignees"
        className="min-h-6 min-w-6 items-center rounded-lg px-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
        onClick={(e) => void handleClear(e)}
      >
        <Icons.CloseIcon className="text-[16px]" />
      </button>
    </div>
  );
};

export default Assignees;
