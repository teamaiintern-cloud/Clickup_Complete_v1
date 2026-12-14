/**
 * LangGraph State Definition (`lib/ai/brain/state.ts`)
 * ====================================================
 *
 * Defines `BrainStateAnnotation` using `@langchain/langgraph`'s `Annotation.Root`.
 * Every node in our compiled `StateGraph` (`loadMemory` -> `supervisor` ->
 * specialist agent -> `finalizeAndSaveMemory`) reads and updates these cleanly
 * typed state fields.
 */

import { Annotation } from "@langchain/langgraph";
import type {
  ActiveEntity,
  BrainActionCard,
  BrainChatTurn,
  BrainCitation,
  BrainExecutionContext,
  BrainMode,
  BrainWorkspaceMetadata,
  LongTermMemoryItem,
  RagChunk,
} from "./types";

export const BrainStateAnnotation = Annotation.Root({
  // --- Request inputs ---
  userInput: Annotation<string>({ reducer: (_, y) => y, default: () => "" }),
  mode: Annotation<BrainMode>({ reducer: (_, y) => y, default: () => "chat" }),
  skillTitle: Annotation<string>({ reducer: (_, y) => y, default: () => "" }),
  customSystemPrompt: Annotation<string>({ reducer: (_, y) => y, default: () => "" }),
  uiModel: Annotation<string>({ reducer: (_, y) => y, default: () => "gemini-3.5-flash-lite" }),
  apiModel: Annotation<string>({ reducer: (_, y) => y, default: () => "gemini-3.5-flash-lite" }),
  threadId: Annotation<string>({ reducer: (_, y) => y, default: () => "" }),

  // --- Authenticated Workspace Context & Execution Handle ---
  workspaceContext: Annotation<BrainCitation[]>({ reducer: (_, y) => y, default: () => [] }),
  workspaceMeta: Annotation<BrainWorkspaceMetadata>({ reducer: (_, y) => y, default: () => ({}) }),
  execCtx: Annotation<BrainExecutionContext | null>({ reducer: (_, y) => y, default: () => null }),

  // --- Memory, Active Entities & Vector RAG Layer ---
  shortTermHistory: Annotation<BrainChatTurn[]>({ reducer: (_, y) => y, default: () => [] }),
  recentEntities: Annotation<ActiveEntity[]>({ reducer: (_, y) => y, default: () => [] }),
  threadSummary: Annotation<string>({ reducer: (_, y) => y, default: () => "" }),
  longTermMemories: Annotation<LongTermMemoryItem[]>({ reducer: (_, y) => y, default: () => [] }),
  memoriesSaved: Annotation<LongTermMemoryItem[]>({ reducer: (_, y) => y, default: () => [] }),
  ragChunks: Annotation<RagChunk[]>({ reducer: (_, y) => y, default: () => [] }),

  // --- Supervisor Routing & Execution ---
  selectedAgent: Annotation<string>({ reducer: (_, y) => y, default: () => "conversation_agent" }),
  agentLabel: Annotation<string>({ reducer: (_, y) => y, default: () => "Brain Assistant" }),
  intent: Annotation<string>({ reducer: (_, y) => y, default: () => "chat" }),
  executedActions: Annotation<BrainActionCard[]>({ reducer: (_, y) => y, default: () => [] }),

  // --- Final Output ---
  connected: Annotation<boolean>({ reducer: (_, y) => y, default: () => false }),
  finalResponse: Annotation<string>({ reducer: (_, y) => y, default: () => "" }),
  guardReason: Annotation<string>({ reducer: (_, y) => y, default: () => "" }),
});

export type BrainGraphState = typeof BrainStateAnnotation.State;
