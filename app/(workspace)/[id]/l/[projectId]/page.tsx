"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import ViewsBarContainer from "@/components/layout/sub-nav/ViewsBarContainer";
import WidgetHeader from "@/components/layout/sub-nav/WidgetHeader";
import List from "@/features/home/Components/ComponentsAssignedContent/List";
import { useData } from "@/components/providers/DataProvider/DataProvider";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { getListDetailsInWorkspace } from "@/lib/supabase/data";
import {
  ListBadgeIcon,
  ShellBreadcrumbs,
  WorkspaceBadgeIcon,
} from "@/components/layout/shell-states/ShellBreadcrumbs";
import { ListViewSkeleton } from "@/components/layout/shell-states/ShellSkeleton";
import { PermissionDeniedState } from "@/components/layout/shell-states/PermissionDeniedState";
import { ViewControlsProvider, useViewControls } from "@/features/views/ViewControls";
import ViewToolbar from "@/features/views/ViewToolbar";
import BoardView from "@/features/views/BoardView";
import CalendarView from "@/features/views/CalendarView";
import TableView from "@/features/views/TableView";
const GanttView = dynamic(() => import("@/features/views/GanttView"), {
  ssr: false,
  loading: () => <div className="p-4 text-xs text-cu-text-muted">Loading Gantt…</div>,
});
const ExtraViews = dynamic(() => import("@/features/views/ExtraViews"), {
  ssr: false,
  loading: () => <div className="p-4 text-xs text-cu-text-muted">Loading view…</div>,
});
import ViewGapBar from "@/features/views/ViewGapBar";
import { useTasksQuery } from "@/hooks/useTaskQuery";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { applyViewQuery, defaultViewId } from "@/lib/views/viewState";
import { useCustomValues } from "@/features/views/useCustomValues";
import { ListDescription } from "@/features/suite/ListDescription";

function AlternateView({ activeView }: { activeView: string }) {
  const { workspaceId } = useGetCurrentWorkspace();
  const { spaceId, listId } = useData();
  const controls = useViewControls();
  const { userId } = useCurrentAuthUser();
  const { data: tasks = [] } = useTasksQuery(workspaceId || "", spaceId, listId);
  const taskIds = tasks.map((task) => task.id).filter((id): id is string => Boolean(id));
  const customValues = useCustomValues(taskIds);
  const shown = applyViewQuery(
    tasks.map((task) => ({
      ...task,
      assigneeIds: (task.assignees ?? []).map((assignee) => assignee.id).filter(Boolean),
      tagNames: (task.tags ?? []).map((tag) => tag.name),
      customValues: customValues.data?.[task.id || ""] ?? {},
    })),
    controls ?? {
      filter: { status: "", priority: "", search: "" },
      sortField: "position",
      sortDirection: "asc",
      groupBy: "status",
    },
    { userId: userId ?? undefined }
  );
  if (activeView === "board") return <BoardView tasks={shown} />;
  if (activeView === "calendar") return <CalendarView tasks={shown} />;
  if (activeView === "table") return <TableView tasks={shown} />;
  if (activeView === "gantt") return <GanttView tasks={shown} />;
  if (["timeline", "workload", "box", "team", "map", "activity", "everything", "embed"].includes(activeView)) {
    return <ExtraViews view={activeView} tasks={shown} listId={listId} />;
  }
  return null;
}

function ListRealtimeSync({ workspaceId, listId }: { workspaceId: string; listId: string }) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!workspaceId || !listId) return;
    const supabase = createClient();
    const invalidateTasks = () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    };
    const channel = supabase
      .channel(`list-views:${listId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `list_id=eq.${listId}` }, invalidateTasks)
      .on("postgres_changes", { event: "*", schema: "public", table: "subtasks" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["subtasks"] });
        invalidateTasks();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "task_dependencies" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["viewDependencies"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "gantt_baselines", filter: `list_id=eq.${listId}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ["ganttBaselines", listId] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "custom_field_values" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["customValues"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "task_assignees" }, invalidateTasks)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, listId, queryClient]);
  return null;
}

const SUPPORTED_LIST_VIEWS = new Set([
  "list",
  "board",
  "calendar",
  "gantt",
  "table",
  "timeline",
  "workload",
  "team",
  "map",
  "activity",
  "doc",
  "embed",
]);

function DefaultViewOpener({
  onSelectView,
  skipAutoSelect,
}: {
  onSelectView: (view: string) => void;
  skipAutoSelect?: boolean;
}) {
  const controls = useViewControls();
  const applied = useRef("");
  useEffect(() => {
    if (skipAutoSelect) return;
    if (!controls || controls.savedViews.length === 0) return;
    const preferred =
      controls.savedViews.find((item) => item.id === controls.selectedId) ??
      controls.savedViews.find((item) => item.id === defaultViewId(controls.savedViews));
    if (!preferred || applied.current === preferred.id) return;
    applied.current = preferred.id;
    controls.applyView(preferred);
    onSelectView(preferred.viewType);
  }, [controls, onSelectView, skipAutoSelect]);
  return null;
}

export default function Page() {
  const params = useParams();
  const searchParams = useSearchParams();
  const rawViewParam = (searchParams?.get("view") || "").trim().toLowerCase();
  const requestedView = SUPPORTED_LIST_VIEWS.has(rawViewParam) ? rawViewParam : "";
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId =
    (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const projectId = typeof params?.projectId === "string" ? params.projectId : "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const {
    spaceId,
    spaceName,
    listName,
    setSpaceId,
    setSpaceName,
    setListId,
    setListName,
  } = useData();

  const [activeView, setActiveView] = useState<string>(requestedView || "list");
  const [resolving, setResolving] = useState<boolean>(true);
  const [accessDenied, setAccessDenied] = useState<boolean>(false);

  useEffect(() => {
    if (requestedView) {
      setActiveView(requestedView);
    }
  }, [requestedView]);

  useEffect(() => {
    let cancelled = false;
    if (!workspaceId || !projectId) {
      setResolving(false);
      return;
    }

    setResolving(true);
    setAccessDenied(false);
    getListDetailsInWorkspace(workspaceId, projectId)
      .then((details) => {
        if (cancelled) return;
        if (!details) {
          setAccessDenied(true);
          setResolving(false);
          return;
        }
        setSpaceId(details.spaceId);
        setSpaceName(details.spaceName);
        setListId(details.listId);
        setListName(details.listName);
        localStorage.setItem("spaceId", details.spaceId);
        localStorage.setItem("listId", details.listId);
        setResolving(false);
      })
      .catch(() => {
        if (!cancelled) {
          setAccessDenied(true);
          setResolving(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId, projectId, setSpaceId, setSpaceName, setListId, setListName]);

  if (accessDenied) {
    return (
      <PermissionDeniedState
        title="List unavailable"
        description="This list does not exist or you do not have permission to access it in the current workspace."
        backHref={workspaceId ? `/${workspaceId}/home` : "/"}
      />
    );
  }

  return (
    <div className="flex flex-col flex-1 min-w-0 w-full bg-cu-page">
      <WidgetHeader className="justify-between gap-2">
        <ShellBreadcrumbs
          items={[
            {
              label: workspace?.name || "Workspace",
              href: workspaceId ? `/${workspaceId}/home` : "/",
              icon: <WorkspaceBadgeIcon name={workspace?.name} />,
            },
            ...(spaceName
              ? [
                  {
                    label: spaceName,
                    href:
                      workspaceId && spaceId
                        ? `/${workspaceId}/o/${spaceId}`
                        : undefined,
                  },
                ]
              : []),
            {
              label: listName || "Everything",
              icon: <ListBadgeIcon />,
            },
          ]}
        />
        <span className="shrink-0 rounded-[4px] bg-cu-accent-soft px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
          {listName || "List"}
        </span>
      </WidgetHeader>
      <ListDescription listId={projectId} />

      <ViewControlsProvider workspaceId={workspaceId} listId={projectId}>
        <ListRealtimeSync workspaceId={workspaceId} listId={projectId} />
        <DefaultViewOpener
          onSelectView={setActiveView}
          skipAutoSelect={Boolean(requestedView)}
        />
        <ViewsBarContainer
          spaceName={listName || "Everything"}
          activeView={activeView}
          onSelectView={setActiveView}
        />
        <ViewToolbar activeView={activeView} onSelectView={setActiveView} />
        <ViewGapBar activeView={activeView} onSelectView={setActiveView} />

        {resolving ? (
          <ListViewSkeleton />
        ) : activeView === "list" ? (
          <div className="flex-1 min-w-0 overflow-x-auto">
            <List />
          </div>
        ) : (
          <AlternateView activeView={activeView} />
        )}
      </ViewControlsProvider>
    </div>
  );
}
