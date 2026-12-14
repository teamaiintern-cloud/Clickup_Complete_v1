/**
 * Workspace TanStack React Query Cache Invalidation (`lib/ai/cacheInvalidation.ts`)
 * =================================================================================
 *
 * Called immediately whenever ClickUp Brain (in `/[id]/ai` or `/[id]/skills`)
 * emits an Action Card or completes a turn so SPA navigation to Lists, Board,
 * Gantt, Table, Calendar, My Tasks, Home, Task Detail Modal, Whiteboards,
 * Dashboards, Docs, Meetings, Goals, or Automations ALWAYS reflects the newly
 * persisted Postgres data immediately — zero stale cache!
 */

import type { QueryClient } from "@tanstack/react-query";

export type ActionCardEntityHint = {
  entityId?: string;
  entityType?: string;
};

/**
 * Invalidate all workspace React Query caches affected by ClickUp Brain actions.
 */
export async function invalidateWorkspaceActionCaches(
  queryClient: QueryClient,
  workspaceId: string,
  cards: ActionCardEntityHint[] = []
): Promise<void> {
  if (!workspaceId) return;

  const types = new Set(
    cards.map((c) => String(c.entityType ?? "").trim().toLowerCase()).filter(Boolean)
  );
  const invalidateAll = types.size === 0;
  const tasks: Promise<unknown>[] = [];

  if (invalidateAll || types.has("task")) {
    tasks.push(
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["task"] }),
      queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["myTasks"] }),
      queryClient.invalidateQueries({ queryKey: ["myWork"] }),
      queryClient.invalidateQueries({ queryKey: ["assignedToMe"] }),
      queryClient.invalidateQueries({ queryKey: ["homeTasks"] }),
      queryClient.invalidateQueries({ queryKey: ["user2task"] }),
      queryClient.invalidateQueries({ queryKey: ["spaceOverview"] }),
      queryClient.invalidateQueries({ queryKey: ["folderOverview"] }),
      queryClient.invalidateQueries({ queryKey: ["folderView"] }),
      queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
      queryClient.invalidateQueries({ queryKey: ["hierarchy"] }),
      queryClient.invalidateQueries({ queryKey: ["skillStudioContext", workspaceId] })
    );
  }

  if (invalidateAll || types.has("whiteboard")) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ["whiteboards"] }));
  }

  if (invalidateAll || types.has("dashboard")) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ["dashboards"] }));
  }

  if (invalidateAll || types.has("doc")) {
    tasks.push(
      queryClient.invalidateQueries({ queryKey: ["docs"] }),
      queryClient.invalidateQueries({ queryKey: ["skillStudioContext", workspaceId] })
    );
  }

  if (invalidateAll || types.has("meeting")) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ["meetings"] }));
  }

  if (invalidateAll || types.has("goal")) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ["goals"] }));
  }

  if (invalidateAll || types.has("automation")) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ["automationsV2"] }));
  }

  if (invalidateAll || types.has("memory")) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ["brainMemories", workspaceId] }));
  }

  await Promise.all(tasks);
}
