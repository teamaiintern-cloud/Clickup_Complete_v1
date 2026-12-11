"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import useSpacesQuery from "@/hooks/useSpacesQuery";
import { getLists } from "@/app/server-actions/List/getLists";
import { createNewTask, friendlyErrorMessage, listWorkspaceProfiles } from "@/lib/supabase/data";
import { TaskPriority, TaskStatus } from "@/app/(dashboard)/[id]/home/types";
import type { List, Task as TaskModel } from "@/app/server-actions/types";
import { useData } from "@/context/DataProvider/DataProvider";

interface QuickCreateTaskProps {
  onCreated?: () => void;
}

export default function Task({ onCreated }: QuickCreateTaskProps) {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { spaceId: ctxSpaceId, listId: ctxListId, setSpaceId, setListId } = useData();
  const { data: spaces = [] } = useSpacesQuery();

  const [selectedSpaceId, setSelectedSpaceId] = useState(ctxSpaceId || "");
  const [lists, setLists] = useState<List[]>([]);
  const [selectedListId, setSelectedListId] = useState(ctxListId || "");
  const [taskName, setTaskName] = useState("");
  const [details, setDetails] = useState("");
  const [status, setStatus] = useState<TaskStatus>(TaskStatus.todo);
  const [priority, setPriority] = useState<TaskPriority>(TaskPriority.normal);
  const [fullMode, setFullMode] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>([]);
  const [estimateMinutes, setEstimateMinutes] = useState("");

  const { data: workspaceMembers = [] } = useQuery({
    queryKey: ["workspaceProfiles", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const toggleAssignee = (userId: string) => {
    setSelectedAssigneeIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };
  const [durationMinutes, setDurationMinutes] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [recurrenceRule, setRecurrenceRule] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!selectedSpaceId && spaces.length > 0) {
      setSelectedSpaceId(spaces[0].id);
    }
  }, [spaces, selectedSpaceId]);

  useEffect(() => {
    let cancelled = false;
    if (!workspaceId || !selectedSpaceId) {
      setLists([]);
      return;
    }
    getLists(workspaceId, selectedSpaceId)
      .then((result) => {
        if (cancelled) return;
        setLists(result);
        if (result.length > 0 && !result.some((l) => l.id === selectedListId)) {
          setSelectedListId(result[0].id);
        }
      })
      .catch(() => {
        if (!cancelled) setLists([]);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, selectedSpaceId, selectedListId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmed = taskName.trim();
    if (!trimmed) {
      setError("Task name is required.");
      return;
    }
    if (!workspaceId || !selectedSpaceId || !selectedListId) {
      setError("Please select a space and list first.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        id: "",
        taskName: trimmed,
        details: details.trim(),
        status,
        priority,
        assignees: workspaceMembers
          .filter((m) => selectedAssigneeIds.includes(m.id))
          .map((m) => ({
            id: m.id,
            userName: m.signUpFullName || m.signUpEmail || "Member",
            email: m.signUpEmail || "",
          })),
        createdAt: { seconds: 0, nanoseconds: 0 },
        lastUpdated: { seconds: 0, nanoseconds: 0 },
        startDate: startDate ? new Date(`${startDate}T09:00:00`) : null,
        dueDate: dueDate ? new Date(`${dueDate}T17:00:00`) : null,
        timeEstimate: null,
        timeEstimateMinutes: estimateMinutes ? Number(estimateMinutes) : null,
        durationMinutes: durationMinutes ? Number(durationMinutes) : null,
        isPrivate,
        recurrenceRule: recurrenceRule || undefined,
        subtasks: [],
      } as unknown as TaskModel;

      const created = await createNewTask(
        payload,
        workspaceId,
        selectedSpaceId,
        selectedListId
      );
      setSpaceId(selectedSpaceId);
      setListId(selectedListId);
      localStorage.setItem("spaceId", selectedSpaceId);
      localStorage.setItem("listId", selectedListId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["spaceOverview"] }),
        queryClient.invalidateQueries({ queryKey: ["folderView"] }),
        queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
      ]);
      onCreated?.();
      if (created?.id) {
        router.push(`/${workspaceId}/l/${selectedListId}`);
      }
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 font-sans">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="quick-create-space"
            className="block text-[11px] font-medium text-cu-text-muted mb-1"
          >
            Space
          </label>
          <select
            id="quick-create-space"
            value={selectedSpaceId}
            onChange={(e) => setSelectedSpaceId(e.target.value)}
            className="w-full rounded-lg border border-cu-border bg-cu-surface px-2.5 py-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          >
            {spaces.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="quick-create-list"
            className="block text-[11px] font-medium text-cu-text-muted mb-1"
          >
            List
          </label>
          <select
            id="quick-create-list"
            value={selectedListId}
            onChange={(e) => setSelectedListId(e.target.value)}
            className="w-full rounded-lg border border-cu-border bg-cu-surface px-2.5 py-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          >
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <input
          type="text"
          value={taskName}
          onChange={(e) => setTaskName(e.target.value)}
          placeholder="Task name..."
          className="w-full rounded-lg border border-cu-border bg-cu-page px-3 py-2 text-sm font-medium text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
        />
      </div>

      <div>
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          rows={fullMode ? 4 : 2}
          placeholder="Add description (optional)..."
          className="w-full rounded-lg border border-cu-border bg-cu-page px-3 py-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none resize-none"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Task status"
            value={status}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
            className="rounded-lg border border-cu-border bg-cu-surface px-2.5 py-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          >
            <option value={TaskStatus.todo}>To do</option>
            <option value={TaskStatus.inProgress}>In Progress</option>
            <option value={TaskStatus.completed}>Completed</option>
          </select>

          <select
            aria-label="Task priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            className="rounded-lg border border-cu-border bg-cu-surface px-2.5 py-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          >
            <option value={TaskPriority.urgent}>Urgent</option>
            <option value={TaskPriority.high}>High</option>
            <option value={TaskPriority.normal}>Normal</option>
            <option value={TaskPriority.low}>Low</option>
            <option value={TaskPriority.none}>No Priority</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setFullMode((v) => !v)}
          className="text-xs font-medium text-cu-accent-text hover:underline"
        >
          {fullMode ? "Hide full options" : "Full create options"}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-cu-text-muted mb-1">
            Start Date
          </label>
          <input
            type="date"
            aria-label="Start Date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full rounded-lg border border-cu-border bg-cu-surface px-2.5 py-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-cu-text-muted mb-1">
            Due Date
          </label>
          <input
            type="date"
            aria-label="Due Date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="w-full rounded-lg border border-cu-border bg-cu-surface px-2.5 py-1.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          />
        </div>
      </div>

      {workspaceMembers.length > 0 && (
        <div>
          <label className="block text-[11px] font-medium text-cu-text-muted mb-1">
            Assignees ({selectedAssigneeIds.length} selected)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {workspaceMembers.map((member) => {
              const active = selectedAssigneeIds.includes(member.id);
              const label = member.signUpFullName || member.signUpEmail || "Member";
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => toggleAssignee(member.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                      : "border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                  }`}
                >
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-cu-accent text-[9px] font-semibold text-white">
                    {label.charAt(0).toUpperCase()}
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {fullMode && (
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-cu-text-muted mb-1">
                Time Estimate (minutes)
              </label>
              <input
                type="number"
                min={0}
                value={estimateMinutes}
                onChange={(e) => setEstimateMinutes(e.target.value)}
                placeholder="e.g. 90"
                className="w-full rounded-lg border border-cu-border bg-cu-page px-2.5 py-1 text-xs text-cu-text"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-cu-text-muted mb-1">
                Duration (minutes)
              </label>
              <input
                type="number"
                min={0}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                placeholder="e.g. 60"
                className="w-full rounded-lg border border-cu-border bg-cu-page px-2.5 py-1 text-xs text-cu-text"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              aria-label="Recurrence"
              value={recurrenceRule}
              onChange={(e) => setRecurrenceRule(e.target.value)}
              className="rounded-lg border border-cu-border bg-cu-page px-2.5 py-1 text-xs text-cu-text"
            >
              <option value="">No recurrence</option>
              <option value="daily">Recur: Daily</option>
              <option value="weekly">Recur: Weekly</option>
              <option value="monthly">Recur: Monthly</option>
            </select>

            <label className="flex items-center gap-2 text-xs text-cu-text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
              />
              Private task
            </label>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-red-500">{error}</p>}

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-cu-border">
        <button
          type="button"
          onClick={onCreated}
          className="rounded-lg border border-cu-border px-3 py-1.5 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-cu-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-60"
        >
          {submitting ? "Creating..." : "Create Task"}
        </button>
      </div>
    </form>
  );
}
