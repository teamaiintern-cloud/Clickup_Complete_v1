import { EditPriority } from "@/features/tasks/components/EditPriority";
import { Priority } from "@/features/tasks/components/PriorityIcon";
import { useTaskById } from "@/hooks/useTaskById";
import { Icons } from "@/icons/icons";
import { useTaskRouteParams as useParams } from "@/features/tasks/modal/TaskModalContext";

import React, { useState } from "react";
import Skeleton from "@/components/ui/Skeleton";

const TaskPriority = () => {
  const [openPrioritySelection, setOpenPrioritySelection] = useState(false);
  const params = useParams();
  const taskId = params.taskId as string;

  const { data: task, isLoading } = useTaskById(taskId);
  return (
    <div className="grid grid-cols-[minmax(130px,1fr)_minmax(150px,2fr)] gap-1">
      <button
        type="button"
        onClick={() => setOpenPrioritySelection((p) => !p)}
        className="flex h-9 items-center gap-2 font-sans text-sm text-cu-text-secondary hover:text-cu-text"
      >
        <Icons.FlagIcon className="text-[16px] text-cu-text-muted" />
        Priority
      </button>
      <div
        className="flex h-9 cursor-pointer items-center gap-2 rounded-md pl-[6px] hover:bg-cu-hover/60"
        onClick={() => setOpenPrioritySelection(true)}
      >
        <div className="relative flex h-6 items-center gap-1 rounded px-[6px] font-sans text-sm font-medium text-cu-text-secondary">
          {isLoading ? (
            <Skeleton width={120} height={26} borderRadius={4} />
          ) : (
            <div className="flex w-32 flex-row items-center gap-2">
              <Priority taskPriority={task?.priority} />
              <p className="text-sm capitalize text-cu-text">
                {task?.priority || "None"}
              </p>
            </div>
          )}

          {openPrioritySelection && (
            <div className="absolute top-10">
              <EditPriority
                setOpenPrioritySelection={setOpenPrioritySelection}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TaskPriority;
