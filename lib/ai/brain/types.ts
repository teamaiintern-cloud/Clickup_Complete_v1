/**
 * ClickUp Brain — Shared TypeScript Domain Types (`lib/ai/brain/types.ts`)
 * ========================================================================
 *
 * Central type contracts shared across the TypeScript LangGraph `StateGraph`,
 * specialist agents, direct Supabase/RBAC tools, Next.js API routes, and UI.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkspaceRole } from "@/lib/permissions/rbac";

export type BrainChatTurn = {
  role: "user" | "assistant";
  content: string;
  agent_used?: string;
  action_cards?: BrainActionCard[];
};

export type BrainCitation = {
  type: "task" | "doc" | "space" | "list" | "dashboard" | "goal";
  id: string;
  title: string;
  meta: string;
};

export type BrainActionCard = {
  entityId?: string;
  entityType:
    | "task"
    | "whiteboard"
    | "dashboard"
    | "doc"
    | "meeting"
    | "goal"
    | "automation"
    | "memory";
  title: string;
  subtitle?: string;
  href?: string;
  badges?: string[];
  details?: Record<string, string>;
  status?: "active" | "deleted";
};

export type ActiveEntity = {
  entityType: string;
  entityId: string;
  title: string;
  href: string;
  status: "active" | "deleted";
};

export type LongTermMemoryItem = {
  id?: string;
  content: string;
  scope?: "user" | "workspace" | string;
  category?: string;
  importance?: number;
  updated_at?: string;
};

export type RagChunk = {
  id?: string;
  sourceType?: string;
  sourcePath?: string;
  title: string;
  content: string;
  score?: number;
};

export type RecentWorkspaceTask = {
  id: string;
  title: string;
  createdAt?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  priority?: string | null;
  status?: string | null;
  listId?: string | null;
  listName?: string | null;
  spaceName?: string | null;
};

export type BrainWorkspaceMetadata = {
  workspaceId?: string;
  workspaceName?: string;
  userId?: string;
  userName?: string;
  userRole?: string; // "OWNER" | "ADMIN" | "EMPLOYEE" | "GUEST"
  members?: Array<{ id: string; name: string; email?: string }>;
  spaces?: Array<{ id: string; name: string }>;
  lists?: Array<{ id: string; name: string; spaceName?: string }>;
  recentTasks?: RecentWorkspaceTask[];
};

export type BrainMode = "chat" | "writer" | "fields" | "summarize" | "skill";

export type BrainExecutionContext = {
  /** Authenticated `@supabase/ssr` server client (enforces Postgres RLS on every query). */
  supabase?: SupabaseClient | null;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  roleLabel: string;
};

export type BrainRunInput = {
  message: string;
  model?: string;
  mode?: BrainMode;
  skillTitle?: string;
  systemPrompt?: string;
  threadId?: string;
  history?: BrainChatTurn[];
  workspaceContext?: BrainCitation[];
  workspaceMeta?: BrainWorkspaceMetadata;
  recentEntities?: ActiveEntity[];
  longTermMemories?: LongTermMemoryItem[];
  ragChunks?: RagChunk[];
};

export type BrainRunResult = {
  ok: true;
  connected: boolean;
  model: string;
  apiModel: string;
  reply: string;
  threadId: string;
  agentUsed: string;
  selectedAgent: string;
  intent: string;
  actionCards: BrainActionCard[];
  memoriesSaved: LongTermMemoryItem[];
  guardReason: string;
  ragSources: Array<{ title: string; sourcePath: string }>;
};

export type BrainStreamEvent =
  | { type: "meta"; citations: BrainCitation[]; model: string }
  | { type: "status"; text: string }
  | { type: "token"; text: string }
  | { type: "action"; card: BrainActionCard }
  | { type: "error"; error: string }
  | ({ type: "done" } & BrainRunResult);
