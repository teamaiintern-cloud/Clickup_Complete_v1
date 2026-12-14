"use client";

import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CuDialog } from "@/components/ui/CuDialog";
import { CuButton } from "@/components/ui/CuButton";
import { saveTaskTemplate, updateTaskTemplate } from "@/lib/supabase/suite";
import { parseEstimateToMinutes } from "@/lib/dateHelpers";
import type { UnifiedTaskTemplate } from "@/features/templates/starterTemplates";

const CUSTOM_CATEGORIES = [
  "Engineering & Bugs",
  "Product & Sprints",
  "Marketing & Content",
  "Operations & HR",
  "Client Delivery",
];

const ACCENT_SWATCHES = ["#7b68ee", "#4f46e5", "#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#ec4899"];

interface CreateTemplateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  canShareWorkspace: boolean;
  editingTemplate?: UnifiedTaskTemplate | null;
  onSaved: () => Promise<void> | void;
}

export function CreateTemplateModal({
  open,
  onOpenChange,
  workspaceId,
  canShareWorkspace,
  editingTemplate,
  onSaved,
}: CreateTemplateModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Product & Sprints");
  const [accentColor, setAccentColor] = useState("#7b68ee");
  const [isShared, setIsShared] = useState(true);
  const [taskName, setTaskName] = useState("");
  const [details, setDetails] = useState("");
  const [status, setStatus] = useState<"todo" | "in_progress" | "completed">("todo");
  const [priority, setPriority] = useState<"urgent" | "high" | "normal" | "low">("normal");
  const [estimateInput, setEstimateInput] = useState("1h");
  const [tagsText, setTagsText] = useState("");
  const [subtasks, setSubtasks] = useState<string[]>([]);
  const [subtaskDraft, setSubtaskDraft] = useState("");
  const [checklistName, setChecklistName] = useState("Checklist");
  const [checklistItems, setChecklistItems] = useState<string[]>([]);
  const [checklistDraft, setChecklistDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    if (editingTemplate) {
      setName(editingTemplate.isStarter ? `${editingTemplate.name} (Copy)` : editingTemplate.name);
      setDescription(editingTemplate.description);
      setCategory(editingTemplate.category || "Product & Sprints");
      setAccentColor(editingTemplate.accentColor || "#7b68ee");
      setIsShared(editingTemplate.isWorkspaceShared);
      setTaskName(editingTemplate.payload.taskName);
      setDetails(editingTemplate.payload.details);
      setStatus(editingTemplate.payload.status);
      setPriority(editingTemplate.payload.priority);
      setEstimateInput(
        editingTemplate.payload.timeEstimateMinutes
          ? `${editingTemplate.payload.timeEstimateMinutes}m`
          : ""
      );
      setTagsText(editingTemplate.payload.tags.join(", "));
      setSubtasks([...editingTemplate.payload.subtasks]);
      setChecklistName(editingTemplate.payload.checklistName || "Checklist");
      setChecklistItems([...editingTemplate.payload.checklistItems]);
    } else {
      setName("");
      setDescription("");
      setCategory("Product & Sprints");
      setAccentColor("#7b68ee");
      setIsShared(canShareWorkspace);
      setTaskName("");
      setDetails("");
      setStatus("todo");
      setPriority("normal");
      setEstimateInput("1h");
      setTagsText("");
      setSubtasks([]);
      setChecklistName("Checklist");
      setChecklistItems([]);
    }
    setSubtaskDraft("");
    setChecklistDraft("");
    setError("");
  }, [open, editingTemplate, canShareWorkspace]);

  const moveSubtask = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= subtasks.length) return;
    const copy = [...subtasks];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setSubtasks(copy);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !workspaceId || saving) return;
    setError("");
    setSaving(true);
    try {
      const parsedMinutes = estimateInput.trim() ? parseEstimateToMinutes(estimateInput.trim()) : null;
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 6);
      const payload = {
        taskName: taskName.trim() || name.trim(),
        details: details.trim(),
        status,
        priority,
        timeEstimateMinutes: parsedMinutes && parsedMinutes > 0 ? parsedMinutes : null,
        tags,
        subtasks,
        checklistName: checklistName.trim() || "Checklist",
        checklistItems,
      };
      const shareFlag = canShareWorkspace ? isShared : false;

      if (editingTemplate && !editingTemplate.isStarter) {
        await updateTaskTemplate(editingTemplate.id, {
          name: name.trim(),
          description: description.trim(),
          category,
          accentColor,
          isWorkspaceShared: shareFlag,
          payload,
        });
        toast.success(`Updated template "${name.trim()}"`);
      } else {
        await saveTaskTemplate(workspaceId, name.trim(), payload, {
          description: description.trim(),
          category,
          accentColor,
          icon: "clipboard",
          isWorkspaceShared: shareFlag,
        });
        toast.success(`Saved template "${name.trim()}"`);
      }

      await onSaved();
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save template.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <CuDialog
      open={open}
      onOpenChange={onOpenChange}
      title={editingTemplate && !editingTemplate.isStarter ? "Edit Custom Template" : "Create Custom Task Template"}
      description="Pre-configure priority, time estimate, tags, subtasks, and checklists to reuse across your workspace."
      contentClassName="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="max-h-[76vh] space-y-4 overflow-y-auto p-4 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-name">
              Template Name *
            </label>
            <input
              id="tpl-name"
              data-testid="custom-template-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. API Integration Checklist"
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-category">
              Category
            </label>
            <select
              id="tpl-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            >
              {CUSTOM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-desc">
            Short Description
          </label>
          <input
            id="tpl-desc"
            data-testid="custom-template-description"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="When should teammates use this template?"
            className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          />
        </div>

        {/* Default Task Settings */}
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="space-y-1 sm:col-span-2">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-task-name">
              Default Task Title
            </label>
            <input
              id="tpl-task-name"
              type="text"
              value={taskName}
              onChange={(e) => setTaskName(e.target.value)}
              placeholder="Defaults to template name"
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-priority">
              Priority
            </label>
            <select
              id="tpl-priority"
              data-testid="custom-template-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as typeof priority)}
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            >
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-estimate">
              Time Estimate
            </label>
            <input
              id="tpl-estimate"
              data-testid="custom-template-estimate"
              type="text"
              value={estimateInput}
              onChange={(e) => setEstimateInput(e.target.value)}
              placeholder="e.g. 2h, 45m"
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-status">
              Default Status
            </label>
            <select
              id="tpl-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            >
              <option value="todo">To Do</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-tags">
              Tags (comma separated)
            </label>
            <input
              id="tpl-tags"
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="Backend, Security, Q1"
              className="h-9 w-full rounded-lg border border-cu-border bg-cu-page px-3 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-cu-text-secondary" htmlFor="tpl-details">
            Default Task Description
          </label>
          <textarea
            id="tpl-details"
            rows={3}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Add acceptance criteria, links, or standard sections..."
            className="w-full rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          />
        </div>

        {/* Subtasks Builder */}
        <div className="space-y-2 rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-cu-text-muted">
            Pre-Defined Subtasks ({subtasks.length})
          </div>
          {subtasks.length > 0 ? (
            <ul className="space-y-1">
              {subtasks.map((st, idx) => (
                <li
                  key={`${st}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-page px-2.5 py-1.5"
                >
                  <span className="truncate text-cu-text">{st}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label="Move subtask up"
                      onClick={() => moveSubtask(idx, -1)}
                      className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="Move subtask down"
                      onClick={() => moveSubtask(idx, 1)}
                      className="rounded p-1 text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="Remove subtask"
                      onClick={() => setSubtasks((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-cu-text-muted hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex gap-2">
            <input
              type="text"
              data-testid="custom-template-subtask-input"
              value={subtaskDraft}
              onChange={(e) => setSubtaskDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (subtaskDraft.trim()) {
                    setSubtasks((prev) => [...prev, subtaskDraft.trim()]);
                    setSubtaskDraft("");
                  }
                }
              }}
              placeholder="Add a subtask step..."
              className="h-8 flex-1 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
            <button
              type="button"
              data-testid="custom-template-subtask-add"
              onClick={() => {
                if (subtaskDraft.trim()) {
                  setSubtasks((prev) => [...prev, subtaskDraft.trim()]);
                  setSubtaskDraft("");
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-cu-border bg-cu-page px-2.5 font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
        </div>

        {/* Checklist Builder */}
        <div className="space-y-2 rounded-xl border border-cu-border bg-cu-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-cu-text-muted">
              Pre-Defined Checklist ({checklistItems.length})
            </span>
            <input
              type="text"
              value={checklistName}
              onChange={(e) => setChecklistName(e.target.value)}
              placeholder="Checklist name"
              className="h-7 w-44 rounded-md border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text focus:border-cu-accent focus:outline-none"
            />
          </div>
          {checklistItems.length > 0 ? (
            <ul className="space-y-1">
              {checklistItems.map((item, idx) => (
                <li
                  key={`${item}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-cu-border bg-cu-page px-2.5 py-1.5"
                >
                  <span className="truncate text-cu-text">{item}</span>
                  <button
                    type="button"
                    aria-label="Remove checklist item"
                    onClick={() => setChecklistItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-cu-text-muted hover:bg-red-500/10 hover:text-red-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex gap-2">
            <input
              type="text"
              data-testid="custom-template-checklist-input"
              value={checklistDraft}
              onChange={(e) => setChecklistDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (checklistDraft.trim()) {
                    setChecklistItems((prev) => [...prev, checklistDraft.trim()]);
                    setChecklistDraft("");
                  }
                }
              }}
              placeholder="Add a checklist item..."
              className="h-8 flex-1 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
            <button
              type="button"
              data-testid="custom-template-checklist-add"
              onClick={() => {
                if (checklistDraft.trim()) {
                  setChecklistItems((prev) => [...prev, checklistDraft.trim()]);
                  setChecklistDraft("");
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-cu-border bg-cu-page px-2.5 font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
        </div>

        {/* Color & Visibility */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-cu-text-muted">Color:</span>
            {ACCENT_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Color ${hex}`}
                onClick={() => setAccentColor(hex)}
                style={{ backgroundColor: hex }}
                className={`h-5 w-5 rounded-full transition-transform ${
                  accentColor === hex ? "scale-110 ring-2 ring-cu-text ring-offset-2 ring-offset-cu-page" : ""
                }`}
              />
            ))}
          </div>

          {canShareWorkspace ? (
            <label className="inline-flex items-center gap-2 text-[11px] text-cu-text-secondary">
              <input
                type="checkbox"
                checked={isShared}
                onChange={(e) => setIsShared(e.target.checked)}
                className="rounded border-cu-border"
              />
              Share with entire workspace
            </label>
          ) : (
            <span className="text-[11px] text-cu-text-muted">Saved as your personal template</span>
          )}
        </div>

        {error ? <p className="text-xs text-red-500">{error}</p> : null}

        <div className="flex justify-end gap-2 border-t border-cu-border pt-3">
          <CuButton type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </CuButton>
          <CuButton type="submit" variant="primary" data-testid="custom-template-save" disabled={saving}>
            {saving ? "Saving..." : editingTemplate && !editingTemplate.isStarter ? "Save Changes" : "Save Template"}
          </CuButton>
        </div>
      </form>
    </CuDialog>
  );
}
