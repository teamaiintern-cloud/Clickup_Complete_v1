"use client";

import { useUpdateTaskForm } from "@/features/tasks/hooks/useUpdateTaskForm";
import { useTaskFormContext } from "@/components/providers/FormProviders/TaskFormProvider";
import { useTaskById } from "@/hooks/useTaskById";
import { updateTaskExtendedFields } from "@/lib/supabase/taskLifecycle";
import { useQueryClient } from "@tanstack/react-query";
import { useTaskRouteParams as useParams } from "@/features/tasks/modal/TaskModalContext";
import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import Skeleton from "@/components/ui/Skeleton";

const TaskName = () => {
  const params = useParams();
  const taskId = params.taskId as string;

  const { data: task, isLoading } = useTaskById(taskId);
  const { formData, setFormData } = useTaskFormContext();
  const { updateTaskForm } = useUpdateTaskForm();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const {
    register,
    formState: { errors },
    trigger,
    setValue,
  } = useForm();

  useEffect(() => {
    if (task) {
      setDraft(task.taskName || "");
      setValue("taskName", task.taskName);
      trigger("taskName");
    }
  }, [task, setFormData, setValue, trigger]);

  const persistName = async () => {
    const trimmed = draft.trim();
    if (!taskId || !trimmed || trimmed === (task?.taskName ?? "").trim()) return;
    setSaving(true);
    try {
      await updateTaskExtendedFields(taskId, { taskName: trimmed });
      updateTaskForm("taskName", trimmed);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["task", taskId] }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["spaceOverview"] }),
        queryClient.invalidateQueries({ queryKey: ["folderOverview"] }),
        queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
      ]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mb-3 w-full">
      {isLoading ? (
        <Skeleton height={56} borderRadius={8} className="w-full" />
      ) : (
        <input
          type="text"
          data-testid="task-detail-name-input"
          {...register("taskName", {
            required: "Task name is required",
            minLength: { value: 1, message: "Task name is required" },
            maxLength: { value: 200, message: "Task name cannot be longer than 200 characters" },
          })}
          value={draft || formData.taskName || task?.taskName || ""}
          onChange={(e) => {
            const value = e.target.value;
            setDraft(value);
            setValue("taskName", value);
            trigger("taskName");
            updateTaskForm("taskName", value);
          }}
          onBlur={() => void persistName()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          disabled={saving}
          className={`mr-auto w-full rounded-lg border bg-transparent py-[7px] pl-2 font-sans text-2xl font-bold text-cu-text hover:bg-cu-hover/60 focus:border-cu-accent focus:bg-cu-surface focus:outline-none sm:text-3xl ${
            errors.taskName ? "border-red-500" : "border-cu-border"
          }`}
        />
      )}
    </div>
  );
};

export default TaskName;
