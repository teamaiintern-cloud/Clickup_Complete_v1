"use client";

import { Dispatch, SetStateAction, useRef, useState } from "react";
import { Input } from "@/components/ui/Input";
import { Icons } from "@/icons/icons";
import { UsersList } from "@/app/(workspace)/[id]/l/[projectId]/components/UsersList";
import { TaskRowEditableCell } from "@/features/tasks/components/TaskTableRow";
import { useOnClickOutside } from "@/hooks/useOnClickOutside";
import { Task } from "@/types/domain";

type EditAssigneeProps = {
  setTaskRowEditableCell?: Dispatch<SetStateAction<TaskRowEditableCell>>;
  setOpenUserList?: Dispatch<SetStateAction<boolean>>;
  task?: Task;
};

export const EditAssignee = ({
  setTaskRowEditableCell,
  setOpenUserList,
  task,
}: EditAssigneeProps) => {
  const [filterUser, setUserFilter] = useState("");
  const assigneeRef = useRef<HTMLDivElement | null>(null);

  useOnClickOutside(assigneeRef, () => {
    if (setTaskRowEditableCell) setTaskRowEditableCell("");
    else if (setOpenUserList) setOpenUserList(false);
    setUserFilter("");
  });

  return (
    <div
      className="pointer-events-auto z-40"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="w-[280px] divide-y divide-cu-border rounded-lg border border-cu-border bg-cu-elevated text-cu-text shadow-cu-4"
        ref={assigneeRef}
      >
        <div className="p-1.5">
          <Input
            id="search-user"
            value={filterUser}
            onChange={(e) => setUserFilter(e.target.value)}
            placeholder="Search workspace member..."
            className="border-none bg-transparent text-xs text-cu-text placeholder:text-cu-text-muted"
            type="text"
          >
            <Icons.SearchIcon size={13} className="ml-1 text-cu-text-muted" />
          </Input>
        </div>
        <UsersList filterUser={filterUser} task={task} />
      </div>
    </div>
  );
};
