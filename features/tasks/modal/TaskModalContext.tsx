"use client";

import React, { createContext, useContext } from "react";
import { useParams as useNextParams } from "next/navigation";

type TaskModalOverride = {
  taskId: string;
  workspaceId?: string;
};

const TaskModalOverrideContext = createContext<TaskModalOverride | null>(null);

/**
 * Provides an explicit `taskId` (and optional `workspaceId`) so the full ClickUp
 * `TaskModal` tree can be rendered inside a popup dialog over any workspace page
 * (such as `/[id]/artifacts`) without navigating away from the current URL.
 */
export function TaskModalProvider({
  taskId,
  workspaceId,
  children,
}: {
  taskId: string;
  workspaceId?: string;
  children: React.ReactNode;
}) {
  return (
    <TaskModalOverrideContext.Provider value={{ taskId, workspaceId }}>
      {children}
    </TaskModalOverrideContext.Provider>
  );
}

/**
 * Drop-in replacement for Next.js `useParams()` inside `TaskModal` components.
 * Uses `TaskModalProvider` values when mounted in a popup overlay, otherwise
 * delegates transparently to `next/navigation`'s `useParams()`.
 */
export function useTaskRouteParams() {
  const nextParams = useNextParams();
  const override = useContext(TaskModalOverrideContext);
  if (!override) return nextParams;
  return {
    ...nextParams,
    taskId: override.taskId,
    ...(override.workspaceId ? { id: override.workspaceId } : {}),
  };
}
