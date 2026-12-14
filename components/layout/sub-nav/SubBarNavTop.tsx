"use client";

import React, { useState } from "react";
import { useParams } from "next/navigation";
import { Calendar, GanttChartSquare, Kanban, LayoutTemplate, List, Table2 } from "lucide-react";
import ButtonVariant1 from "@/components/ui/ButtonVariant1";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { STARTER_TASK_TEMPLATES, type UnifiedTaskTemplate } from "@/features/templates/starterTemplates";
import { UseTemplateModal } from "@/features/templates/UseTemplateModal";

interface Props {
  activeView?: string;
  onSelectView?: (view: string) => void;
}

const SubBarNavTop = ({
  activeView: controlledActiveView,
  onSelectView,
}: Props) => {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const listId = typeof params?.projectId === "string" ? params.projectId : undefined;
  const [internalActiveView, setInternalActiveView] = useState<string>("list");
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<UnifiedTaskTemplate | null>(null);
  const activeButton = controlledActiveView ?? internalActiveView;

  const selectView = (view: string) => {
    setInternalActiveView(view);
    onSelectView?.(view);
  };

  return (
    <nav
      data-testid="unified-view-bar"
      className="flex min-h-[40px] flex-wrap items-center justify-between gap-2 border-b border-cu-border bg-cu-page px-3 font-sans text-[13px] font-medium text-cu-text-secondary"
    >
      <div className="flex h-10 min-w-0 items-center gap-1 overflow-x-auto capitalize">
        <ButtonVariant1
          testId="view-tab-list"
          onClick={() => selectView("list")}
          isActive={activeButton === "list"}
        >
          <List className="h-3.5 w-3.5" strokeWidth={1.75} />
          List
        </ButtonVariant1>
        <ButtonVariant1
          testId="view-tab-board"
          onClick={() => selectView("board")}
          isActive={activeButton === "board"}
        >
          <Kanban className="h-3.5 w-3.5" strokeWidth={1.75} />
          Board
        </ButtonVariant1>
        <ButtonVariant1
          testId="view-tab-calendar"
          onClick={() => selectView("calendar")}
          isActive={activeButton === "calendar"}
        >
          <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />
          Calendar
        </ButtonVariant1>
        <ButtonVariant1
          testId="view-tab-gantt"
          onClick={() => selectView("gantt")}
          isActive={activeButton === "gantt"}
        >
          <GanttChartSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
          Gantt
        </ButtonVariant1>
        <ButtonVariant1
          testId="view-tab-table"
          onClick={() => selectView("table")}
          isActive={activeButton === "table"}
        >
          <Table2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          Table
        </ButtonVariant1>
      </div>

      {workspaceId ? (
        <div className="relative">
          <button
            type="button"
            data-testid="list-use-template-btn"
            onClick={() => setTemplateMenuOpen((v) => !v)}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-cu-border bg-cu-surface px-2.5 text-xs font-medium text-cu-text-secondary transition-colors hover:border-cu-accent hover:text-cu-accent-text"
          >
            <LayoutTemplate className="h-3.5 w-3.5" />
            <span>Use Template</span>
          </button>

          {templateMenuOpen ? (
            <div
              data-testid="list-template-picker"
              className="absolute right-0 top-9 z-40 w-64 rounded-xl border border-cu-border bg-cu-elevated p-1.5 shadow-lg"
            >
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
                Quick Task Templates
              </div>
              <div className="max-h-60 space-y-0.5 overflow-y-auto">
                {STARTER_TASK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setTemplateMenuOpen(false);
                      setSelectedTemplate(tpl);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-cu-text hover:bg-cu-hover"
                  >
                    <span className="truncate font-medium">{tpl.name}</span>
                    <span className="shrink-0 text-[10px] text-cu-text-muted">{tpl.category.split(" ")[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <UseTemplateModal
            open={Boolean(selectedTemplate)}
            onOpenChange={(open) => {
              if (!open) setSelectedTemplate(null);
            }}
            workspaceId={workspaceId}
            template={selectedTemplate}
            defaultListId={listId}
          />
        </div>
      ) : null}
    </nav>
  );
};

export default SubBarNavTop;
