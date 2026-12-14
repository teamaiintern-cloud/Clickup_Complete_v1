"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  CheckSquare,
  Clock,
  FileText,
  Folder,
  LayoutDashboard,
  List as ListIcon,
  PenTool,
} from "lucide-react";
import CardContainer from "@/features/home/Components/CardContainer";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { getRecents } from "@/lib/supabase/hierarchy";
import { formatEntityTitle, formatEnumLabel } from "@/lib/formatLabels";

function entityIcon(type: string) {
  switch (type.toLowerCase()) {
    case "task":
      return <CheckSquare className="h-3.5 w-3.5 text-cu-accent-text" />;
    case "list":
      return <ListIcon className="h-3.5 w-3.5 text-sky-500" />;
    case "doc":
      return <FileText className="h-3.5 w-3.5 text-indigo-500" />;
    case "dashboard":
      return <LayoutDashboard className="h-3.5 w-3.5 text-emerald-500" />;
    case "whiteboard":
      return <PenTool className="h-3.5 w-3.5 text-amber-500" />;
    default:
      return <Folder className="h-3.5 w-3.5 text-cu-text-muted" />;
  }
}

function recentHref(workspaceId: string, entityType: string, entityId: string): string {
  switch (entityType.toLowerCase()) {
    case "task":
      return `/t/${entityId}`;
    case "list":
      return `/${workspaceId}/l/${entityId}`;
    case "space":
      return `/${workspaceId}/o/${entityId}`;
    case "folder":
      return `/${workspaceId}/f/${entityId}`;
    case "doc":
      return `/${workspaceId}/docs`;
    case "dashboard":
      return `/${workspaceId}/dashboards/${entityId}`;
    case "whiteboard":
      return `/${workspaceId}/whiteboards`;
    default:
      return `/${workspaceId}/home`;
  }
}

export default function RecentsCard({ compact = false }: { compact?: boolean }) {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const recents = useQuery({
    queryKey: ["homeRecents", workspaceId],
    queryFn: () => getRecents(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const items = recents.data ?? [];

  return (
    <CardContainer
      title="Recents"
      icon={<Clock className="h-3.5 w-3.5" />}
      iconBg="bg-indigo-500/12 text-indigo-600 dark:text-indigo-400"
      badge={items.length}
      height="340px"
      compact={compact}
    >
      <div
        data-testid="recents-card"
        className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${compact ? "max-h-[200px]" : "max-h-[280px]"}`}
      >
        {items.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center px-4 text-center">
            <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-cu-surface text-cu-text-muted border border-cu-border">
              <Clock className="h-4 w-4" />
            </span>
            <p className="text-xs font-medium text-cu-text">No recent activity yet</p>
            <p className="mt-0.5 text-[11px] text-cu-text-muted">
              Tasks, Lists, and Docs you open will appear here for quick access.
            </p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {items.map((item) => (
              <Link
                key={item.id}
                href={recentHref(workspaceId, item.entityType, item.entityId)}
                data-testid="recent-item"
                className="flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-xs text-cu-text hover:bg-cu-hover transition-colors"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-cu-surface border border-cu-border">
                    {entityIcon(item.entityType)}
                  </span>
                  <span className="truncate font-medium">
                    {formatEntityTitle(item.label, formatEnumLabel(item.entityType, "Item"))}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-cu-surface px-2 py-0.5 text-[10px] font-medium text-cu-text-muted border border-cu-border">
                  {formatEnumLabel(item.entityType, "Item")}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </CardContainer>
  );
}
