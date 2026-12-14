"use client";

import React, { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { getInitials } from "@/app/(workspace)/[id]/l/[projectId]/utils/getInitials";
import { useTaskFormContext } from "@/components/providers/FormProviders/TaskFormProvider";
import { Task, User } from "@/types/domain";
import { useUpdateTaskForm } from "@/features/tasks/hooks/useUpdateTaskForm";
import { useUser } from "@/components/providers/DataProvider/UserDataProvider";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import getUsersAssignedToWorkspace from "@/lib/actions/user/getUsersAssignedToWorkspace";
import { useData } from "@/components/providers/DataProvider/DataProvider";
import { assignUserToTask, unassignCurrentUserFromTask } from "@/lib/supabase/data";

type UsersListProps = {
  filterUser: string;
  task?: Task;
};

export const UsersList = ({ filterUser, task }: UsersListProps) => {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { spaceId, listId, taskId: ctxTaskId } = useData();
  const queryClient = useQueryClient();

  const { data: users = [], isLoading } = useQuery<User[]>({
    queryKey: ["users", workspaceId],
    queryFn: () => {
      if (!workspaceId) return Promise.resolve([]);
      return getUsersAssignedToWorkspace(workspaceId);
    },
    enabled: Boolean(workspaceId),
  });

  const { updateTaskForm } = useUpdateTaskForm();
  const { formData } = useTaskFormContext();
  const { userId } = useUser();
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  const effectiveTaskId =
    task?.id || formData.id || (typeof params?.taskId === "string" ? params.taskId : "") || ctxTaskId || "";
  const currentAssignees: User[] =
    (formData.id && formData.id === effectiveTaskId ? formData.assignees : task?.assignees) ??
    formData.assignees ??
    [];

  const needle = filterUser.trim().toLowerCase();
  const filteredUsers: User[] = users.filter((singleUser) => {
    if (singleUser.signUpFullName === "Unregistered") return false;
    if (!needle) return true;
    return (
      (singleUser.signUpEmail || "").toLowerCase().includes(needle) ||
      (singleUser.signUpFullName || "").toLowerCase().includes(needle)
    );
  });

  const handleClickOnUser = async (userClicked: User) => {
    if (!effectiveTaskId || busyUserId) return;
    setBusyUserId(userClicked.id);
    setErrorMsg("");

    const isAlreadyAssigned = currentAssignees.some(
      (singleAssignee) => singleAssignee.id === userClicked.id
    );
    const nextAssignees = isAlreadyAssigned
      ? currentAssignees.filter((a) => a.id !== userClicked.id)
      : [...currentAssignees, userClicked];

    // Optimistic form state update
    updateTaskForm("assignees", nextAssignees);

    try {
      if (isAlreadyAssigned) {
        await unassignCurrentUserFromTask(userClicked.id, effectiveTaskId);
      } else {
        await assignUserToTask(userClicked.id, spaceId || "", listId || "", effectiveTaskId);
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["task", effectiveTaskId] }),
        queryClient.invalidateQueries({ queryKey: ["spaceOverview"] }),
        queryClient.invalidateQueries({ queryKey: ["folderOverview"] }),
        queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
      ]);
    } catch (caught) {
      // Revert optimistic state on error
      updateTaskForm("assignees", currentAssignees);
      setErrorMsg(caught instanceof Error ? caught.message : "Could not update assignee.");
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div className="px-2 py-1.5" data-testid="assignee-picker-list">
      {errorMsg && (
        <p className="mb-1 px-1 text-[11px] text-red-500" role="alert">
          {errorMsg}
        </p>
      )}
      {isLoading ? (
        <p className="px-2 py-3 text-center text-xs text-cu-text-muted">Loading workspace members…</p>
      ) : filteredUsers.length === 0 ? (
        <p className="px-2 py-3 text-center text-xs text-cu-text-muted">No workspace members found.</p>
      ) : (
        <ul className="max-h-[280px] space-y-0.5 overflow-y-auto custom-scrollbar">
          {filteredUsers.map((user) => {
            const isAssigned = currentAssignees.some(
              (singleAssignee) => singleAssignee.id === user.id
            );
            const busy = busyUserId === user.id;
            return (
              <li
                key={user.id}
                data-testid="assignee-option"
                data-user-id={user.id}
                data-assigned={isAssigned ? "true" : "false"}
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleClickOnUser(user);
                }}
              >
                <div
                  className={`group/item flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                    isAssigned ? "bg-cu-accent-soft/60" : "hover:bg-cu-hover"
                  } ${busy ? "opacity-60" : ""}`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cu-accent text-xs font-bold text-white ${
                        isAssigned ? "ring-2 ring-cu-accent ring-offset-1 ring-offset-cu-elevated" : ""
                      }`}
                    >
                      {getInitials(user.signUpFullName || user.signUpEmail || "U")}
                    </span>
                    <div className="min-w-0">
                      <p className={`truncate text-xs text-cu-text ${isAssigned ? "font-semibold" : "font-medium"}`}>
                        {user.signUpFullName || user.signUpEmail}
                        {userId === user.id ? (
                          <span className="ml-1 text-[10px] font-normal text-cu-text-muted">(Me)</span>
                        ) : null}
                      </p>
                      {user.signUpEmail && (
                        <p className="truncate text-[10px] text-cu-text-muted">{user.signUpEmail}</p>
                      )}
                    </div>
                  </div>
                  {isAssigned ? (
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cu-accent text-white">
                      <Check className="h-3 w-3 group-hover/item:hidden" />
                      <X className="hidden h-3 w-3 group-hover/item:block" />
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
