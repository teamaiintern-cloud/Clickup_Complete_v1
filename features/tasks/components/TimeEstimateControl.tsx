"use client";

import React, { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Clock, X } from "lucide-react";
import { toast } from "sonner";
import { updateTaskExtendedFields } from "@/lib/supabase/taskLifecycle";
import { formatMinutesLabel, parseEstimateToMinutes } from "@/lib/dateHelpers";
import { CuPopover } from "@/components/ui/CuPopover";

const ESTIMATE_PRESETS: Array<{ label: string; minutes: number }> = [
  { label: "15m", minutes: 15 },
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "2h", minutes: 120 },
  { label: "4h", minutes: 240 },
  { label: "1d", minutes: 480 },
];

export type TimeEstimateControlProps = {
  taskId?: string;
  minutes: number | null | undefined;
  /** Optional custom testId prefix for deterministic E2E/Playwright targeting. */
  testId?: string;
  /** Optional visual compactness. */
  compact?: boolean;
  /** Optional callback invoked immediately after persistence succeeds. */
  onSaved?: (nextMinutes: number | null) => void;
  /** Optional aria-label override. */
  ariaLabel?: string;
};

export function TimeEstimateControl({
  taskId,
  minutes,
  testId = "task-time-estimate",
  compact = false,
  onSaved,
  ariaLabel = "Time estimate",
}: TimeEstimateControlProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const normalizedMinutes =
    typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0
      ? Math.round(minutes)
      : null;

  useEffect(() => {
    if (open) {
      setDraft(normalizedMinutes ? formatMinutesLabel(normalizedMinutes) : "");
      setError("");
      window.setTimeout(() => inputRef.current?.select(), 20);
    }
  }, [open, normalizedMinutes]);

  const parsedPreview = parseEstimateToMinutes(draft);

  const commitMinutes = async (nextMinutes: number | null) => {
    if (!taskId) return;
    setSaving(true);
    setError("");
    try {
      await updateTaskExtendedFields(taskId, {
        timeEstimateMinutes: nextMinutes,
      });
      onSaved?.(nextMinutes);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["task", taskId] }),
        queryClient.invalidateQueries({ queryKey: ["myTasks"] }),
        queryClient.invalidateQueries({ queryKey: ["spaceOverview"] }),
        queryClient.invalidateQueries({ queryKey: ["folderOverview"] }),
        queryClient.invalidateQueries({ queryKey: ["folderView"] }),
        queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
        queryClient.invalidateQueries({ queryKey: ["workspaceTasks"] }),
      ]);
      setOpen(false);
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Could not save time estimate.";
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const parsed = parseEstimateToMinutes(draft);
    if (parsed === undefined) {
      setError('Enter a valid duration like "30m", "2h", "1h 30m", "1.5h", or "1d".');
      return;
    }
    await commitMinutes(parsed);
  };

  return (
    <CuPopover
      open={open}
      onOpenChange={setOpen}
      contentClassName="w-64 p-3"
      trigger={
        <button
          type="button"
          data-testid={testId}
          aria-label={ariaLabel}
          disabled={!taskId || saving}
          onClick={(e) => e.stopPropagation()}
          className={`inline-flex items-center gap-1 rounded-md border transition-colors ${
            compact ? "h-6 px-1.5 text-[11px]" : "h-7 px-2 text-xs"
          } ${
            normalizedMinutes
              ? "border-cu-border bg-cu-surface font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text"
              : "border-transparent bg-transparent text-cu-text-muted hover:border-cu-border hover:bg-cu-surface hover:text-cu-text"
          }`}
        >
          <Clock className="h-3 w-3 shrink-0 opacity-75" />
          <span className="whitespace-nowrap">
            {normalizedMinutes ? formatMinutesLabel(normalizedMinutes) : compact ? "—" : "Add estimate"}
          </span>
        </button>
      }
    >
      <form
        onSubmit={(e) => {
          e.stopPropagation();
          void handleSubmit(e);
        }}
        onClick={(e) => e.stopPropagation()}
        className="space-y-2.5 text-xs"
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold text-cu-text">Time Estimate</span>
          {normalizedMinutes !== null && (
            <button
              type="button"
              data-testid={`${testId}-clear`}
              disabled={saving}
              onClick={() => void commitMinutes(null)}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-red-500 hover:bg-red-500/10"
            >
              <X className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>

        <div className="space-y-1">
          <input
            ref={inputRef}
            type="text"
            data-testid={`${testId}-input`}
            aria-label="Time estimate input"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setOpen(false);
              }
            }}
            placeholder="e.g. 30m, 2h, 1h 30m, 1.5h, 1d"
            className="h-8 w-full rounded-md border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
          />
          <div className="flex items-center justify-between text-[10px] text-cu-text-muted">
            <span>Supports m, h, d (1d = 8h)</span>
            {draft.trim() && parsedPreview !== undefined && (
              <span className="font-semibold text-cu-accent-text">
                = {parsedPreview === null ? "Cleared" : formatMinutesLabel(parsedPreview)}
              </span>
            )}
          </div>
          {error && (
            <p className="text-[11px] text-red-500" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {ESTIMATE_PRESETS.map((preset) => {
            const active = normalizedMinutes === preset.minutes;
            return (
              <button
                key={preset.label}
                type="button"
                data-testid={`${testId}-preset-${preset.label}`}
                disabled={saving}
                onClick={() => void commitMinutes(preset.minutes)}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                    : "border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex justify-end gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="h-7 rounded-md border border-cu-border bg-cu-surface px-2.5 text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid={`${testId}-save`}
            disabled={saving}
            className="h-7 rounded-md bg-cu-accent px-3 text-[11px] font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </CuPopover>
  );
}
