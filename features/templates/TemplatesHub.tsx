"use client";

import React, { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bug,
  Calendar,
  CheckSquare,
  ClipboardList,
  Clock,
  Copy,
  Eye,
  FileText,
  Flag,
  LayoutTemplate,
  ListChecks,
  Megaphone,
  Pencil,
  Plus,
  Search,
  Shield,
  Sparkles,
  Tag,
  Trash2,
  Users,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { useWorkspacePermissions } from "@/hooks/useWorkspacePermissions";
import { deleteTaskTemplate, listTaskTemplates } from "@/lib/supabase/suite";
import { HubFrame } from "@/features/suite/HubFrame";
import { CuDialog } from "@/components/ui/CuDialog";
import { CuButton } from "@/components/ui/CuButton";
import { formatMinutesLabel } from "@/lib/dateHelpers";
import { formatPriorityLabel } from "@/lib/formatLabels";
import {
  STARTER_TASK_TEMPLATES,
  TEMPLATE_CATEGORIES,
  normalizeTemplatePayload,
  type TemplateCategory,
  type UnifiedTaskTemplate,
} from "@/features/templates/starterTemplates";
import { UseTemplateModal } from "@/features/templates/UseTemplateModal";
import { CreateTemplateModal } from "@/features/templates/CreateTemplateModal";

function renderTemplateIcon(iconName: string, className = "h-4 w-4") {
  switch (iconName) {
    case "bug":
      return <Bug className={className} />;
    case "file-text":
      return <FileText className={className} />;
    case "zap":
      return <Zap className={className} />;
    case "shield":
      return <Shield className={className} />;
    case "users":
      return <Users className={className} />;
    case "megaphone":
      return <Megaphone className={className} />;
    case "alert-triangle":
      return <AlertTriangle className={className} />;
    case "calendar":
      return <Calendar className={className} />;
    default:
      return <ClipboardList className={className} />;
  }
}

function priorityColorClass(priority: string) {
  switch (priority) {
    case "urgent":
      return "bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25";
    case "high":
      return "bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25";
    case "low":
      return "bg-slate-500/12 text-slate-600 dark:text-slate-400 border-slate-500/25";
    default:
      return "bg-sky-500/12 text-sky-600 dark:text-sky-400 border-sky-500/25";
  }
}

export default function TemplatesHub() {
  const params = useParams();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const perms = useWorkspacePermissions(workspaceId);

  const [category, setCategory] = useState<TemplateCategory>("All");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [previewTemplate, setPreviewTemplate] = useState<UnifiedTaskTemplate | null>(null);
  const [useTemplateTarget, setUseTemplateTarget] = useState<UnifiedTaskTemplate | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<UnifiedTaskTemplate | null>(null);

  const customQuery = useQuery({
    queryKey: ["taskTemplates", workspaceId],
    queryFn: () => listTaskTemplates(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const refreshTemplates = async () => {
    await queryClient.invalidateQueries({ queryKey: ["taskTemplates", workspaceId] });
  };

  const allTemplates = useMemo<UnifiedTaskTemplate[]>(() => {
    const customList: UnifiedTaskTemplate[] = (customQuery.data ?? []).map((row) => ({
      id: row.id,
      isStarter: false,
      name: row.name,
      description: row.description || "Custom reusable task template.",
      category: row.category || "Product & Sprints",
      icon: row.icon || "clipboard",
      accentColor: row.accentColor || "#7b68ee",
      isWorkspaceShared: row.isWorkspaceShared,
      createdBy: row.createdBy,
      payload: normalizeTemplatePayload(row.payload, row.name),
    }));
    return [...customList, ...STARTER_TASK_TEMPLATES];
  }, [customQuery.data]);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTemplates.filter((tpl) => {
      if (category === "My Custom Templates" && tpl.isStarter) return false;
      if (category !== "All" && category !== "My Custom Templates" && tpl.category !== category) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        tpl.name,
        tpl.description,
        tpl.category,
        ...tpl.payload.tags,
        ...tpl.payload.subtasks,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allTemplates, category, search]);

  const canManageTemplate = (tpl: UnifiedTaskTemplate) => {
    if (tpl.isStarter) return false;
    return perms.isOwnerOrAdmin || (Boolean(userId) && tpl.createdBy === userId);
  };

  const handleDelete = async (tpl: UnifiedTaskTemplate) => {
    try {
      await deleteTaskTemplate(tpl.id);
      toast.success(`Deleted template "${tpl.name}"`);
      await refreshTemplates();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete template.");
    }
  };

  return (
    <HubFrame
      title="Task Templates"
      subtitle="Launch structured tasks with pre-built subtasks, checklists, priorities, tags, and time estimates in one click."
      error={error || (customQuery.error instanceof Error ? customQuery.error.message : "")}
      actions={
        <button
          type="button"
          data-testid="create-custom-template-btn"
          onClick={() => {
            setEditingTemplate(null);
            setCreateOpen(true);
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cu-accent px-3.5 text-xs font-semibold text-white shadow-sm hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          Create Custom Template
        </button>
      }
    >
      <div className="mx-auto max-w-6xl space-y-5 pb-10">
        {/* Search & Category Filter Strip */}
        <div className="flex flex-col gap-3 rounded-2xl border border-cu-border bg-cu-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-cu-text-muted" />
              <input
                type="text"
                data-testid="templates-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search templates, tags, or subtasks..."
                aria-label="Search task templates"
                className="h-9 w-full rounded-lg border border-cu-border bg-cu-page pl-9 pr-3 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2 text-[11px] text-cu-text-muted">
              <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2.5 py-1">
                <LayoutTemplate className="h-3.5 w-3.5 text-cu-accent-text" />
                {STARTER_TASK_TEMPLATES.length} Starter · {(customQuery.data ?? []).length} Custom
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {TEMPLATE_CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  data-testid={`template-cat-${cat.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                  onClick={() => setCategory(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-cu-accent text-white shadow-sm"
                      : "border border-cu-border bg-cu-page text-cu-text-secondary hover:border-cu-accent hover:text-cu-text"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Template Cards Grid */}
        {filteredTemplates.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-cu-border bg-cu-surface/50 p-10 text-center">
            <LayoutTemplate className="mx-auto h-8 w-8 text-cu-text-muted" />
            <h3 className="mt-2 text-sm font-semibold text-cu-text">No templates match your filter</h3>
            <p className="mt-1 text-xs text-cu-text-muted">
              Try a different category or create a new reusable custom template for your team.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredTemplates.map((tpl) => (
              <article
                key={tpl.id}
                data-testid="task-template-card"
                data-template-id={tpl.id}
                className="group flex flex-col justify-between rounded-2xl border border-cu-border bg-cu-surface p-4 shadow-sm transition-all hover:border-cu-accent/60 hover:shadow-md"
              >
                <div>
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        style={{ backgroundColor: `${tpl.accentColor}20`, color: tpl.accentColor }}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                      >
                        {renderTemplateIcon(tpl.icon, "h-4 w-4")}
                      </span>
                      <div className="min-w-0">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
                          {tpl.category}
                        </span>
                        <h3 className="truncate text-sm font-bold text-cu-text">{tpl.name}</h3>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                        tpl.isStarter
                          ? "border-cu-border bg-cu-page text-cu-text-muted"
                          : "border-cu-accent/30 bg-cu-accent-soft text-cu-accent-text"
                      }`}
                    >
                      {tpl.isStarter ? "Starter" : tpl.isWorkspaceShared ? "Workspace" : "Personal"}
                    </span>
                  </div>

                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-cu-text-secondary">
                    {tpl.description}
                  </p>

                  {/* Metadata Badges */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${priorityColorClass(
                        tpl.payload.priority
                      )}`}
                    >
                      <Flag className="h-2.5 w-2.5" />
                      {formatPriorityLabel(tpl.payload.priority)}
                    </span>
                    {tpl.payload.timeEstimateMinutes ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary">
                        <Clock className="h-2.5 w-2.5" />
                        {formatMinutesLabel(tpl.payload.timeEstimateMinutes)}
                      </span>
                    ) : null}
                    {tpl.payload.subtasks.length > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary">
                        <ListChecks className="h-2.5 w-2.5" />
                        {tpl.payload.subtasks.length} subtasks
                      </span>
                    ) : null}
                    {tpl.payload.checklistItems.length > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary">
                        <CheckSquare className="h-2.5 w-2.5" />
                        {tpl.payload.checklistItems.length} checklist
                      </span>
                    ) : null}
                  </div>

                  {tpl.payload.tags.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {tpl.payload.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-md bg-cu-page px-1.5 py-0.5 text-[10px] text-cu-text-muted border border-cu-border"
                        >
                          <Tag className="h-2.5 w-2.5" />
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Actions Footer */}
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-cu-border/70 pt-3">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewTemplate(tpl)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-cu-border bg-cu-page px-2.5 text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                    >
                      <Eye className="h-3.5 w-3.5" /> Preview
                    </button>
                    <button
                      type="button"
                      title="Duplicate as custom template"
                      aria-label="Duplicate template"
                      onClick={() => {
                        setEditingTemplate({ ...tpl, isStarter: true });
                        setCreateOpen(true);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-cu-border bg-cu-page text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {canManageTemplate(tpl) ? (
                      <>
                        <button
                          type="button"
                          title="Edit template"
                          aria-label="Edit template"
                          onClick={() => {
                            setEditingTemplate(tpl);
                            setCreateOpen(true);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-cu-border bg-cu-page text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete template"
                          aria-label="Delete template"
                          onClick={() => void handleDelete(tpl)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-cu-border bg-cu-page text-cu-text-muted hover:bg-red-500/10 hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    data-testid="use-template-btn"
                    onClick={() => setUseTemplateTarget(tpl)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-cu-accent px-3 text-[11px] font-semibold text-white shadow-sm hover:opacity-90"
                  >
                    <Sparkles className="h-3 w-3" /> Use Template
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Preview Modal */}
      <CuDialog
        open={Boolean(previewTemplate)}
        onOpenChange={(open) => {
          if (!open) setPreviewTemplate(null);
        }}
        title={previewTemplate?.name || "Template Preview"}
        description={previewTemplate?.description || ""}
        contentClassName="max-w-lg"
      >
        {previewTemplate ? (
          <div className="space-y-4 p-4 text-xs">
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-full border border-cu-border bg-cu-surface px-2.5 py-0.5 font-medium text-cu-text">
                Priority: {formatPriorityLabel(previewTemplate.payload.priority)}
              </span>
              {previewTemplate.payload.timeEstimateMinutes ? (
                <span className="rounded-full border border-cu-border bg-cu-surface px-2.5 py-0.5 text-cu-text-secondary">
                  Estimate: {formatMinutesLabel(previewTemplate.payload.timeEstimateMinutes)}
                </span>
              ) : null}
            </div>

            {previewTemplate.payload.details ? (
              <div className="rounded-xl border border-cu-border bg-cu-surface p-3 whitespace-pre-wrap text-cu-text-secondary">
                {previewTemplate.payload.details}
              </div>
            ) : null}

            {previewTemplate.payload.subtasks.length > 0 ? (
              <div>
                <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-cu-text-muted">
                  Subtasks ({previewTemplate.payload.subtasks.length})
                </h4>
                <ul className="space-y-1">
                  {previewTemplate.payload.subtasks.map((st, idx) => (
                    <li key={idx} className="flex items-center gap-2 rounded-lg border border-cu-border bg-cu-page px-2.5 py-1.5 text-cu-text">
                      <ListChecks className="h-3.5 w-3.5 text-cu-accent-text" />
                      <span>{st}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {previewTemplate.payload.checklistItems.length > 0 ? (
              <div>
                <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-cu-text-muted">
                  {previewTemplate.payload.checklistName || "Checklist"} ({previewTemplate.payload.checklistItems.length})
                </h4>
                <ul className="space-y-1">
                  {previewTemplate.payload.checklistItems.map((item, idx) => (
                    <li key={idx} className="flex items-center gap-2 rounded-lg border border-cu-border bg-cu-page px-2.5 py-1.5 text-cu-text">
                      <CheckSquare className="h-3.5 w-3.5 text-emerald-500" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-cu-border pt-3">
              <CuButton variant="ghost" onClick={() => setPreviewTemplate(null)}>
                Close
              </CuButton>
              <CuButton
                variant="primary"
                onClick={() => {
                  const chosen = previewTemplate;
                  setPreviewTemplate(null);
                  setUseTemplateTarget(chosen);
                }}
              >
                Use Template
              </CuButton>
            </div>
          </div>
        ) : null}
      </CuDialog>

      {/* One-Click Use Template Modal */}
      <UseTemplateModal
        open={Boolean(useTemplateTarget)}
        onOpenChange={(open) => {
          if (!open) setUseTemplateTarget(null);
        }}
        workspaceId={workspaceId}
        template={useTemplateTarget}
      />

      {/* Create / Edit Custom Template Modal */}
      <CreateTemplateModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        workspaceId={workspaceId}
        canShareWorkspace={perms.isOwnerOrAdmin}
        editingTemplate={editingTemplate}
        onSaved={refreshTemplates}
      />
    </HubFrame>
  );
}
