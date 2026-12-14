"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckSquare,
  Clock,
  Flag,
  FolderKanban,
  ListChecks,
  Sparkles,
  Tag,
} from "lucide-react";
import { toast } from "sonner";
import { CuDialog } from "@/components/ui/CuDialog";
import { CuButton } from "@/components/ui/CuButton";
import { useWorkspaceHierarchy } from "@/hooks/useWorkspaceHierarchy";
import getUsersAssignedToWorkspace from "@/lib/actions/user/getUsersAssignedToWorkspace";
import { applyTaskTemplate } from "@/lib/supabase/suite";
import { formatMinutesLabel, dateInputToIso } from "@/lib/dateHelpers";
import { formatPriorityLabel } from "@/lib/formatLabels";
import type { UnifiedTaskTemplate } from "@/features/templates/starterTemplates";

interface UseTemplateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  template: UnifiedTaskTemplate | null;
  defaultListId?: string;
  onCreated?: (task: { id: string; listId: string; name: string }) => void;
}

export function UseTemplateModal({
  open,
  onOpenChange,
  workspaceId,
  template,
  defaultListId,
  onCreated,
}: UseTemplateModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: hierarchy } = useWorkspaceHierarchy(workspaceId);
  const { data: members = [] } = useQuery({
    queryKey: ["users", workspaceId],
    queryFn: () => getUsersAssignedToWorkspace(workspaceId),
    enabled: Boolean(workspaceId && open),
  });

  const availableLists = useMemo(() => {
    const spacesById = new Map((hierarchy?.spaces ?? []).map((s) => [s.id, s.name]));
    return (hierarchy?.lists ?? []).map((l) => ({
      id: l.id,
      name: l.name || "List",
      spaceName: (l.spaceId ? spacesById.get(l.spaceId) : undefined) || "Space",
    }));
  }, [hierarchy]);

  const [customTitle, setCustomTitle] = useState("");
  const [selectedListId, setSelectedListId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  if (!template) return null;

  const effectiveTitle = customTitle || template.payload.taskName || template.name;
  const effectiveListId = selectedListId || defaultListId || availableLists[0]?.id || "";

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId || creating) return;
    setError("");
    setCreating(true);
    try {
      const created = await applyTaskTemplate(
        workspaceId,
        {
          taskName: template.payload.taskName,
          details: template.payload.details,
          status: template.payload.status,
          priority: template.payload.priority,
          timeEstimateMinutes: template.payload.timeEstimateMinutes,
          tags: template.payload.tags,
          subtasks: template.payload.subtasks,
          checklistName: template.payload.checklistName,
          checklistItems: template.payload.checklistItems,
        },
        {
          listId: effectiveListId || undefined,
          taskName: effectiveTitle.trim() || template.name,
          dueDate: dueDate ? dateInputToIso(dueDate) : null,
          assigneeIds: assigneeId ? [assigneeId] : [],
        }
      );
      toast.success(`Created "${created.name}" from template`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup", workspaceId] }),
      ]);
      onOpenChange(false);
      setCustomTitle("");
      setDueDate("");
      setAssigneeId("");
      if (onCreated) {
        onCreated(created);
      } else {
        router.push(`/t/${created.id}`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not apply template.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <CuDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setError("");
          setCustomTitle("");
        }
      }}
      title={`Use Template: ${template.name}`}
      description="Choose a target list and customize details before creating the task with all subtasks and checklists."
      contentClassName="max-w-lg"
    >
      <form onSubmit={(e) => void handleApply(e)} className="space-y-4 p-4 text-xs">
        {/* Included metadata preview */}
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] font-medium text-cu-text">
              <Flag className="h-3 w-3 text-cu-accent-text" />
              {formatPriorityLabel(template.payload.priority)} Priority
            </span>
            {template.payload.timeEstimateMinutes ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] text-cu-text-secondary">
                <Clock className="h-3 w-3" />
                {formatMinutesLabel(template.payload.timeEstimateMinutes)}
              </span>
            ) : null}
            {template.payload.subtasks.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] text-cu-text-secondary">
                <ListChecks className="h-3 w-3" />
                {template.payload.subtasks.length} Subtasks
              </span>
            ) : null}
            {template.payload.checklistItems.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[11px] text-cu-text-secondary">
                <CheckSquare className="h-3 w-3" />
                {template.payload.checklistItems.length} Checklist Items
              </span>
            ) : null}
            {template.payload.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full bg-cu-accent/12 px-2 py-0.5 text-[10px] font-medium text-cu-accent-text"
              >
                <Tag className="h-2.5 w-2.5" />
                {tag}
              </span>
            ))}
          </div>
          {template.description ? (
            <p className="text-[11px] leading-relaxed text-cu-text-muted">{template.description}</p>
          ) : null}
        </div>

        {/* Task Name */}
        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-apply-title">
            Task Title
          </label>
          <input
            id="tpl-apply-title"
            data-testid="template-apply-title"
            type="text"
            required
            value={customTitle || template.payload.taskName}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Enter task title"
            className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          />
        </div>

        {/* Target List (Human Space / List names — zero UUIDs!) */}
        <div className="space-y-1">
          <label className="flex items-center gap-1 text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-apply-list">
            <FolderKanban className="h-3.5 w-3.5 text-cu-text-muted" />
            Destination List
          </label>
          <select
            id="tpl-apply-list"
            data-testid="template-apply-list"
            value={effectiveListId}
            onChange={(e) => setSelectedListId(e.target.value)}
            className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          >
            {availableLists.length === 0 ? (
              <option value="">Default Workspace List</option>
            ) : (
              availableLists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.spaceName} / {list.name}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Optional Due Date & Assignee */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-apply-due">
              Due Date (optional)
            </label>
            <input
              id="tpl-apply-due"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-apply-assignee">
              Assignee (optional)
            </label>
            <select
              id="tpl-apply-assignee"
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.signUpFullName || m.signUpEmail}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error ? <p className="text-xs text-red-500">{error}</p> : null}

        <div className="flex justify-end gap-2 border-t border-cu-border pt-3">
          <CuButton type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </CuButton>
          <CuButton
            type="submit"
            variant="primary"
            data-testid="template-apply-confirm"
            disabled={creating}
          >
            <Sparkles className="mr-1 h-3.5 w-3.5" />
            {creating ? "Creating Task..." : "Create Task"}
          </CuButton>
        </div>
      </form>
    </CuDialog>
  );
}
