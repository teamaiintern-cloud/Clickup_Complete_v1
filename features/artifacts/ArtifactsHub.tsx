"use client";

import React, { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Download,
  Eye,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  List as ListIcon,
  ListTodo,
  Paperclip,
  Search,
  User,
  X,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import {
  listWorkspaceArtifactsDetailed,
  type DetailedArtifactItem,
} from "@/lib/supabase/shell";
import { HubFrame } from "@/features/suite/HubFrame";
import TaskPopupDialog from "@/features/tasks/modal/TaskPopupDialog";
import { formatRelativeShort } from "@/lib/formatLabels";

type ArtifactCategory =
  | "All"
  | "Images"
  | "PDFs"
  | "Documents"
  | "Spreadsheets"
  | "Code & Archives"
  | "Clips";

const CATEGORIES: ArtifactCategory[] = [
  "All",
  "Images",
  "PDFs",
  "Documents",
  "Spreadsheets",
  "Code & Archives",
  "Clips",
];

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function classifyArtifact(item: Pick<DetailedArtifactItem, "kind" | "mimeType" | "fileName">): Exclude<ArtifactCategory, "All"> {
  if (item.kind === "clip") return "Clips";
  const mime = item.mimeType.toLowerCase();
  const ext = item.fileName.split(".").pop()?.toLowerCase() ?? "";

  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) {
    return "Images";
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return "PDFs";
  }
  if (
    mime.includes("spreadsheet") ||
    mime.includes("excel") ||
    mime === "text/csv" ||
    ["csv", "xls", "xlsx", "ods", "tsv"].includes(ext)
  ) {
    return "Spreadsheets";
  }
  if (
    mime.includes("zip") ||
    mime.includes("tar") ||
    mime.includes("gzip") ||
    mime.includes("json") ||
    mime.includes("javascript") ||
    ["zip", "tar", "gz", "7z", "rar", "json", "ts", "tsx", "js", "py", "sql", "yaml", "yml", "html", "css"].includes(ext)
  ) {
    return "Code & Archives";
  }
  if (mime.startsWith("video/") || ["mp4", "webm", "mov"].includes(ext)) {
    return "Clips";
  }
  return "Documents";
}

function getArtifactVisual(cat: Exclude<ArtifactCategory, "All">) {
  switch (cat) {
    case "Images":
      return { Icon: FileImage, bg: "bg-sky-500/15 text-sky-600 dark:text-sky-400" };
    case "PDFs":
      return { Icon: FileText, bg: "bg-rose-500/15 text-rose-600 dark:text-rose-400" };
    case "Spreadsheets":
      return { Icon: FileSpreadsheet, bg: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" };
    case "Code & Archives":
      return { Icon: FileCode2, bg: "bg-amber-500/15 text-amber-600 dark:text-amber-400" };
    case "Clips":
      return { Icon: Film, bg: "bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400" };
    default:
      return { Icon: FileArchive, bg: "bg-violet-500/15 text-violet-600 dark:text-violet-400" };
  }
}

export default function ArtifactsHub() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";

  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<ArtifactCategory>("All");
  const [sortBy, setSortBy] = useState<"newest" | "largest" | "name">("newest");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [openTaskModalId, setOpenTaskModalId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<DetailedArtifactItem | null>(null);

  const artifactsQuery = useQuery({
    queryKey: ["workspaceArtifactsDetailed", workspaceId],
    queryFn: () => listWorkspaceArtifactsDetailed(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const allItems = useMemo(() => artifactsQuery.data ?? [], [artifactsQuery.data]);

  const metrics = useMemo(() => {
    let totalBytes = 0;
    let images = 0;
    let docsAndPdfs = 0;
    let other = 0;
    for (const item of allItems) {
      totalBytes += item.sizeBytes || 0;
      const cat = classifyArtifact(item);
      if (cat === "Images") images += 1;
      else if (cat === "PDFs" || cat === "Documents" || cat === "Spreadsheets") docsAndPdfs += 1;
      else other += 1;
    }
    return {
      totalFiles: allItems.length,
      totalBytes,
      images,
      docsAndPdfs,
      other,
    };
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [...allItems];
    if (category !== "All") {
      list = list.filter((it) => classifyArtifact(it) === category);
    }
    if (q) {
      list = list.filter(
        (it) =>
          it.fileName.toLowerCase().includes(q) ||
          (it.taskName ?? "").toLowerCase().includes(q) ||
          (it.listName ?? "").toLowerCase().includes(q) ||
          it.uploaderName.toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      if (sortBy === "largest") return (b.sizeBytes || 0) - (a.sizeBytes || 0);
      if (sortBy === "name") return a.fileName.localeCompare(b.fileName);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return list;
  }, [allItems, category, searchQuery, sortBy]);

  const canInlinePreview = (item: DetailedArtifactItem) => {
    const cat = classifyArtifact(item);
    return cat === "Images" || cat === "PDFs" || cat === "Clips";
  };

  return (
    <HubFrame
      title="Artifacts"
      subtitle="Workspace file gallery for task attachments and Clips — click any file to download immediately, or open its source task in a modal."
      error={artifactsQuery.error instanceof Error ? artifactsQuery.error.message : ""}
      actions={
        <div className="flex items-center gap-1 rounded-lg border border-cu-border bg-cu-surface p-0.5 text-xs">
          <button
            type="button"
            data-testid="artifacts-view-grid"
            onClick={() => setViewMode("grid")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
              viewMode === "grid"
                ? "bg-cu-accent text-white"
                : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Grid
          </button>
          <button
            type="button"
            data-testid="artifacts-view-table"
            onClick={() => setViewMode("table")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
              viewMode === "table"
                ? "bg-cu-accent text-white"
                : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
            }`}
          >
            <ListIcon className="h-3.5 w-3.5" /> Table
          </button>
        </div>
      }
    >
      {/* Summary Strip */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-center gap-3 rounded-xl border border-cu-border bg-cu-surface p-3.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-cu-accent-soft text-cu-accent-text">
            <Paperclip className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[11px] font-medium text-cu-text-muted">Total Files</div>
            <div className="text-lg font-bold text-cu-text" data-testid="artifacts-total-count">
              {metrics.totalFiles}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-cu-border bg-cu-surface p-3.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <HardDrive className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[11px] font-medium text-cu-text-muted">Storage Used</div>
            <div className="text-lg font-bold text-cu-text">
              {metrics.totalBytes > 0 ? formatFileSize(metrics.totalBytes) : "0 KB"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-cu-border bg-cu-surface p-3.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400">
            <FileImage className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[11px] font-medium text-cu-text-muted">Images</div>
            <div className="text-lg font-bold text-cu-text">{metrics.images}</div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-cu-border bg-cu-surface p-3.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-400">
            <FileText className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[11px] font-medium text-cu-text-muted">Docs, PDFs &amp; Other</div>
            <div className="text-lg font-bold text-cu-text">{metrics.docsAndPdfs + metrics.other}</div>
          </div>
        </div>
      </div>

      {/* Search, Category Filter Pills & Sort */}
      <div className="mb-5 space-y-3 rounded-2xl border border-cu-border bg-cu-surface p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-cu-text-muted" />
            <input
              data-testid="artifacts-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search files by filename, task name, list, or uploader…"
              className="h-8 w-full rounded-lg border border-cu-border bg-cu-page pl-8 pr-3 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
            />
          </div>

          <select
            aria-label="Sort artifacts"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "newest" | "largest" | "name")}
            className="h-8 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          >
            <option value="newest">Sort: Newest</option>
            <option value="largest">Sort: Largest</option>
            <option value="name">Sort: Name A–Z</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              data-testid={`artifacts-cat-${cat}`}
              onClick={() => setCategory(cat)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                category === cat
                  ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                  : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Empty State */}
      {filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cu-border bg-cu-surface/60 px-6 py-14 text-center">
          <span className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-cu-accent-soft text-cu-accent-text">
            <FolderOpen className="h-5 w-5" />
          </span>
          <h3 className="text-sm font-semibold text-cu-text">
            {allItems.length === 0 ? "No workspace artifacts yet" : "No files match your filter"}
          </h3>
          <p className="mt-1 max-w-md text-xs text-cu-text-muted">
            Attach images, PDFs, specs, or recordings to any ClickUp Task and they will automatically appear here for one-click download.
          </p>
        </div>
      ) : viewMode === "grid" ? (
        /* GRID GALLERY VIEW */
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredItems.map((item) => {
            const cat = classifyArtifact(item);
            const { Icon, bg } = getArtifactVisual(cat);
            return (
              <div
                key={`${item.kind}-${item.id}`}
                data-testid="artifact-card"
                data-artifact-id={item.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-cu-border bg-cu-surface shadow-sm transition-all hover:border-cu-accent/50"
              >
                {/* Clickable Preview / Thumbnail -> Direct Download */}
                <a
                  href={item.downloadUrl}
                  download={item.fileName}
                  data-testid="artifact-card-download-preview"
                  title={`Click to download ${item.fileName}`}
                  className="relative flex h-36 items-center justify-center overflow-hidden border-b border-cu-border bg-cu-page/80"
                >
                  {item.signedPreviewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.signedPreviewUrl}
                      alt={item.fileName}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className={`inline-flex h-14 w-14 items-center justify-center rounded-2xl ${bg}`}>
                      <Icon className="h-7 w-7" />
                    </div>
                  )}
                  <span className="absolute right-2 top-2 rounded-full border border-cu-border bg-cu-surface/90 px-2 py-0.5 text-[10px] font-semibold text-cu-text shadow-sm">
                    {cat}
                  </span>
                </a>

                {/* Card Body */}
                <div className="flex flex-1 flex-col justify-between p-3.5 text-xs">
                  <div className="space-y-2">
                    <a
                      href={item.downloadUrl}
                      download={item.fileName}
                      data-testid="artifact-filename-link"
                      className="block truncate font-semibold text-cu-text hover:text-cu-accent-text hover:underline"
                      title={`Download ${item.fileName}`}
                    >
                      {item.fileName}
                    </a>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-cu-text-muted">
                      <span>{formatFileSize(item.sizeBytes)}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <User className="h-3 w-3 shrink-0" />
                        {item.uploaderName}
                      </span>
                      <span>·</span>
                      <span>{formatRelativeShort(item.createdAt)}</span>
                    </div>

                    {/* Human Task Name & List Name Badge (0 UUIDs!) */}
                    {item.taskName ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="inline-flex max-w-full items-center gap-1 truncate rounded-md border border-cu-border bg-cu-page px-2 py-0.5 text-[10.5px] font-medium text-cu-text-secondary">
                          <ListTodo className="h-3 w-3 shrink-0 text-cu-accent-text" />
                          <span className="truncate">{item.taskName}</span>
                        </span>
                        {item.listName ? (
                          <span className="truncate rounded-md bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-cu-accent-text">
                            {item.listName}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {/* Direct Download + Open Task Popup + Quick Preview Actions */}
                  <div className="mt-3.5 flex items-center gap-1.5 border-t border-cu-border pt-2.5">
                    <a
                      href={item.downloadUrl}
                      download={item.fileName}
                      data-testid="artifact-download-btn"
                      className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg bg-cu-accent px-2.5 text-[11px] font-semibold text-white hover:bg-cu-accent-hover"
                    >
                      <Download className="h-3 w-3" />
                      Download
                    </a>

                    {item.taskId ? (
                      <button
                        type="button"
                        data-testid="artifact-open-task-btn"
                        onClick={() => setOpenTaskModalId(item.taskId)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-cu-border bg-cu-page px-2.5 text-[11px] font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text"
                      >
                        <ListTodo className="h-3 w-3" />
                        Open Task
                      </button>
                    ) : null}

                    {canInlinePreview(item) ? (
                      <button
                        type="button"
                        data-testid="artifact-preview-btn"
                        aria-label={`Preview ${item.fileName}`}
                        title="Quick Preview"
                        onClick={() => setPreviewItem(item)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* COMPACT TABLE VIEW */
        <div className="overflow-x-auto rounded-2xl border border-cu-border bg-cu-surface">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-cu-border bg-cu-page/70 text-[11px] font-semibold uppercase tracking-wide text-cu-text-muted">
              <tr>
                <th className="px-4 py-2.5">File</th>
                <th className="px-4 py-2.5">Source Task</th>
                <th className="px-4 py-2.5">Uploader</th>
                <th className="px-4 py-2.5">Size</th>
                <th className="px-4 py-2.5">Uploaded</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cu-border">
              {filteredItems.map((item) => {
                const cat = classifyArtifact(item);
                const { Icon, bg } = getArtifactVisual(cat);
                return (
                  <tr
                    key={`${item.kind}-${item.id}`}
                    data-testid="artifact-table-row"
                    className="hover:bg-cu-hover/50"
                  >
                    <td className="px-4 py-2.5">
                      <a
                        href={item.downloadUrl}
                        download={item.fileName}
                        className="flex items-center gap-2.5 font-medium text-cu-text hover:text-cu-accent-text"
                      >
                        <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${bg}`}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="max-w-[220px] truncate">{item.fileName}</span>
                      </a>
                    </td>
                    <td className="px-4 py-2.5">
                      {item.taskName ? (
                        <div className="flex items-center gap-1.5">
                          <span className="max-w-[180px] truncate font-medium text-cu-text-secondary">
                            {item.taskName}
                          </span>
                          {item.listName ? (
                            <span className="rounded bg-cu-accent-soft px-1.5 py-0.5 text-[10px] text-cu-accent-text">
                              {item.listName}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-cu-text-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-cu-text-secondary">{item.uploaderName}</td>
                    <td className="px-4 py-2.5 text-cu-text-muted">{formatFileSize(item.sizeBytes)}</td>
                    <td className="px-4 py-2.5 text-cu-text-muted">{formatRelativeShort(item.createdAt)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <a
                          href={item.downloadUrl}
                          download={item.fileName}
                          data-testid="artifact-download-btn"
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-[11px] font-semibold text-white hover:bg-cu-accent-hover"
                        >
                          <Download className="h-3 w-3" /> Download
                        </a>
                        {item.taskId ? (
                          <button
                            type="button"
                            data-testid="artifact-open-task-btn"
                            onClick={() => setOpenTaskModalId(item.taskId)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2 text-[11px] font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text"
                          >
                            <ListTodo className="h-3 w-3" /> Open Task
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* REAL FULL CLICKUP TASK DETAIL MODAL POPUP OVER ARTIFACTS */}
      {openTaskModalId ? (
        <TaskPopupDialog
          taskId={openTaskModalId}
          workspaceId={workspaceId}
          onClose={() => setOpenTaskModalId(null)}
        />
      ) : null}

      {/* QUICK PREVIEW LIGHTBOX (Images / PDFs / Clips) */}
      {previewItem ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[1px]"
          onClick={() => setPreviewItem(null)}
        >
          <div
            data-testid="artifact-preview-lightbox"
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-cu-border bg-cu-page shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-cu-border bg-cu-surface px-4 py-3 text-xs">
              <div className="min-w-0">
                <div className="truncate font-semibold text-cu-text">{previewItem.fileName}</div>
                <div className="text-[11px] text-cu-text-muted">
                  {formatFileSize(previewItem.sizeBytes)} · Uploaded by {previewItem.uploaderName}
                  {previewItem.taskName ? ` · Task: ${previewItem.taskName}` : ""}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={previewItem.downloadUrl}
                  download={previewItem.fileName}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-[11px] font-semibold text-white hover:bg-cu-accent-hover"
                >
                  <Download className="h-3 w-3" /> Download
                </a>
                {previewItem.taskId ? (
                  <button
                    type="button"
                    onClick={() => {
                      const tid = previewItem.taskId;
                      setPreviewItem(null);
                      if (tid) setOpenTaskModalId(tid);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2.5 text-[11px] font-medium text-cu-text hover:bg-cu-hover"
                  >
                    <ListTodo className="h-3 w-3" /> Open Task
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setPreviewItem(null)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex min-h-[320px] flex-1 items-center justify-center overflow-auto bg-cu-surface/40 p-4">
              {classifyArtifact(previewItem) === "Images" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewItem.signedPreviewUrl || `${previewItem.downloadUrl}&preview=1`}
                  alt={previewItem.fileName}
                  className="max-h-[72vh] max-w-full rounded-lg object-contain shadow-md"
                />
              ) : classifyArtifact(previewItem) === "PDFs" ? (
                <iframe
                  title={previewItem.fileName}
                  src={`${previewItem.downloadUrl}&preview=1`}
                  className="h-[72vh] w-full rounded-lg border border-cu-border bg-white"
                />
              ) : (
                <video
                  src={`${previewItem.downloadUrl}&preview=1`}
                  controls
                  className="max-h-[72vh] max-w-full rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </HubFrame>
  );
}
