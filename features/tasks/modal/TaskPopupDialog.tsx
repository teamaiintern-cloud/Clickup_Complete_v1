"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, PanelRightClose, PanelRightOpen, X } from "lucide-react";
import TaskModal from "@/features/tasks/modal/TaskModal";
import Breadcrumbs from "@/features/tasks/modal/TaskTopMenu/Breadcrumbs";
import CreatedAtInfo from "@/features/tasks/modal/TaskTopMenu/CreatedAtInfo";
import ShareTaskIdButton from "@/features/tasks/modal/TaskTopMenu/ShareTaskIdButton";
import { TaskModalProvider } from "@/features/tasks/modal/TaskModalContext";

export default function TaskPopupDialog({
  taskId,
  workspaceId,
  onClose,
}: {
  taskId: string;
  workspaceId: string;
  onClose: () => void;
}) {
  const [isMenuOpen, setIsMenuOpen] = useState(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      data-testid="artifact-task-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Task Detail Modal"
        data-testid="artifact-task-modal"
        className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-cu-border bg-cu-page shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <TaskModalProvider taskId={taskId} workspaceId={workspaceId}>
          {/* ClickUp Task Top Bar */}
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-cu-border bg-cu-surface px-4">
            <div className="flex min-w-0 items-center gap-3 overflow-hidden">
              <Breadcrumbs />
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="hidden md:flex items-center gap-2">
                <CreatedAtInfo />
                <ShareTaskIdButton />
              </div>

              <Link
                href={`/t/${taskId}`}
                title="Open full task page"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2 text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              >
                <ExternalLink className="h-3 w-3" />
                <span className="hidden sm:inline">Full View</span>
              </Link>

              <button
                type="button"
                title={isMenuOpen ? "Hide activity panel" : "Show activity panel"}
                onClick={() => setIsMenuOpen((v) => !v)}
                className="hidden xl:inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              >
                {isMenuOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              </button>

              <button
                type="button"
                data-testid="artifact-task-modal-close"
                aria-label="Close task modal"
                onClick={onClose}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Real Full ClickUp TaskModal Body */}
          <div className="min-h-0 flex-1 overflow-hidden">
            <TaskModal isMenuOpen={isMenuOpen} onToggleMenu={() => setIsMenuOpen((v) => !v)} />
          </div>
        </TaskModalProvider>
      </div>
    </div>
  );
}
