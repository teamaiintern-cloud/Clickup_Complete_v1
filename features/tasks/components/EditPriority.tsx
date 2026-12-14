import React, { Dispatch, SetStateAction } from "react";
import { useUpdateTask } from "@/hooks/useUpdateTask";
import { useOnClickOutside } from "@/hooks/useOnClickOutside";
import { TaskRowEditableCell } from "@/features/tasks/components/TaskTableRow";
import { useRef } from "react";
import { Priority } from "@/features/tasks/components/PriorityIcon";
import { useUpdateTaskForm } from "@/features/tasks/hooks/useUpdateTaskForm";
import { useTaskFormContext } from "@/components/providers/FormProviders/TaskFormProvider";
import { Icons } from "@/icons/icons";
import { TaskPriority } from "@/types/home";

type EditPriorityProps = {
  setTaskRowEditableCell?: Dispatch<SetStateAction<TaskRowEditableCell>>;
  setOpenPrioritySelection?: Dispatch<SetStateAction<boolean>>;
};

export const EditPriority = ({
  setTaskRowEditableCell,
  setOpenPrioritySelection,
}: EditPriorityProps) => {
  const priorityRef = useRef(null);
  const { updateTaskForm } = useUpdateTaskForm();
  const { mutate } = useUpdateTask();
  const { formData } = useTaskFormContext();

  useOnClickOutside(priorityRef, () => {
    if (setTaskRowEditableCell) setTaskRowEditableCell("");
    else if (setOpenPrioritySelection) setOpenPrioritySelection(false);
  });

  return (
    <div className="relative pointer-events-auto z-40" onClick={(e) => e.stopPropagation()}>
      <div
        className="absolute top-4 w-44 rounded-lg border border-cu-border bg-cu-elevated text-cu-text shadow-cu-4"
        ref={priorityRef}
      >
        <div className="flex flex-col p-2">
          {Object.keys(TaskPriority).map((key) => {
            const isSelected = formData.priority === key;
            if (key === "none") return null;
            const nextPriority = TaskPriority[key as keyof typeof TaskPriority];
            return (
              <div
                key={`priority-${key}`}
                onClick={(e) => {
                  e.stopPropagation();
                  updateTaskForm("priority", nextPriority);
                  mutate({ priority: nextPriority });
                  if (setTaskRowEditableCell) setTaskRowEditableCell("");
                  else if (setOpenPrioritySelection) setOpenPrioritySelection(false);
                }}
                className="flex h-8 cursor-pointer rounded-lg pl-1 hover:bg-cu-hover"
              >
                <div className="flex w-36 flex-row items-center justify-between">
                  <div className="flex flex-row items-center gap-2">
                    <Priority
                      key={`priority-${key}`}
                      taskPriority={key as TaskPriority}
                    />
                    <p
                      className={`text-sm capitalize text-cu-text ${
                        isSelected && "font-semibold"
                      }`}
                    >
                      {key}
                    </p>
                  </div>
                  {isSelected && <Icons.IoMdCheckmark color="indigo" />}
                </div>
              </div>
            );
          })}
        </div>
        <hr className="border-cu-border" />
        <div
          className="m-2 flex h-8 w-40 cursor-pointer items-center gap-3 rounded-lg pl-2 text-xs text-cu-text-secondary hover:bg-cu-hover"
          onClick={(e) => {
            e.stopPropagation();
            updateTaskForm("priority", TaskPriority.none);
            mutate({ priority: TaskPriority.none });
            if (setTaskRowEditableCell) setTaskRowEditableCell("");
            else if (setOpenPrioritySelection) setOpenPrioritySelection(false);
          }}
        >
          <Icons.MdDoNotDisturbAlt color="gray" size={16} /> Clear
        </div>
      </div>
    </div>
  );
};
