/**
 * ClickUp Brain — Compiled TypeScript LangGraph Multi-Agent Orchestrator (`lib/ai/brain/graph.ts`)
 * ================================================================================================
 *
 * Official `@langchain/langgraph` `StateGraph(BrainStateAnnotation)` + `MemorySaver` running
 * 100% natively in TypeScript inside Next.js API routes (Netlify OpenNext single-deploy ready!):
 *
 *   START
 *     │
 *     ▼
 *   [loadMemory]  ── loads Short-Term thread, strictly newest-first Recent Entities,
 *     │              ranked Long-Term memories, and Supabase `pgvector` RAG chunks
 *     ▼
 *   [supervisor]  ── context-aware intent router (Task / Whiteboard / Dashboard / Workspace / Chat)
 *     │
 *     ├──► [task_agent]         (Zod LLM structured extraction + surgical DB read-back)
 *     ├──► [whiteboard_agent]   (Non-overlapping shapes + connectors)
 *     ├──► [dashboard_agent]    (12-col KPI & chart widgets)
 *     ├──► [workspace_agent]    (Docs, Meetings, Goals, RBAC Automations, Memory)
 *     └──► [conversation_agent] (Smart Scope Guardrail + RAG + Skills + Anti-Hallucination)
 *     │
 *     ▼
 *   [finalizeAndSaveMemory] ── strips any stray [1]/UUIDs, persists thread & Long-Term facts
 *     │
 *     ▼
 *   END
 *
 * Exposes TWO entry points:
 *   1. `runBrainSync(input, ctx)`   — runs the full compiled LangGraph for `/api/ai/chat`, `/api/ai/summarize`, Skills
 *   2. `runBrainStream(input, ctx)` — true token-by-token AsyncGenerator SSE stream for `/api/ai/chat/stream`
 */

import { END, MemorySaver, START, StateGraph } from "@langchain/langgraph";
import { resolveModels, streamChatModel } from "./config";
import {
  extractLongTermFacts,
  extractRecentEntities,
  loadMemoryContext,
  saveTurnAndMemories,
} from "./memory";
import { retrieveKnowledgeChunks } from "./rag";
import { BrainStateAnnotation, type BrainGraphState } from "./state";
import {
  buildConversationMessages,
  buildOfflineConversationReply,
  conversationAgentNode,
  sanitizeHallucinatedWriteClaim,
} from "./agents/conversationAgent";
import { dashboardAgentNode } from "./agents/dashboardAgent";
import { supervisorRouterNode } from "./agents/supervisor";
import { taskAgentNode } from "./agents/taskAgent";
import { whiteboardAgentNode } from "./agents/whiteboardAgent";
import { workspaceAgentNode } from "./agents/workspaceAgent";
import type {
  BrainActionCard,
  BrainExecutionContext,
  BrainRunInput,
  BrainRunResult,
  BrainStreamEvent,
} from "./types";

const RAW_UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;
const RAW_BRACKET_CITATION_RE = /\s*\[\d{1,2}\]/g;

/** Clean any stray raw numeric citation brackets (`[1]`) or leaked UUIDs before display. */
export function sanitizeBrainReply(text: string): string {
  return (text || "")
    .replace(RAW_BRACKET_CITATION_RE, "")
    .replace(RAW_UUID_RE, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// LangGraph Lifecycle Nodes: `loadMemory` & `finalizeAndSaveMemory`
// ---------------------------------------------------------------------------

async function loadMemoryNode(state: BrainGraphState): Promise<Partial<BrainGraphState>> {
  const ctx = state.execCtx;
  const supabase = ctx?.supabase ?? null;
  const workspaceId = ctx?.workspaceId || state.workspaceMeta.workspaceId || "";
  const userId = ctx?.userId || state.workspaceMeta.userId || "";

  const [mem, ragChunks] = await Promise.all([
    loadMemoryContext({
      supabase,
      workspaceId,
      userId,
      threadId: state.threadId,
      userQuery: state.userInput,
      fallbackHistory: state.shortTermHistory,
      fallbackEntities: state.recentEntities,
      fallbackMemories: state.longTermMemories,
    }),
    state.ragChunks.length > 0
      ? Promise.resolve(state.ragChunks)
      : retrieveKnowledgeChunks({
          supabase,
          query: state.userInput,
          matchCount: 5,
        }),
  ]);

  return {
    shortTermHistory: mem.shortTermHistory,
    threadSummary: mem.threadSummary,
    longTermMemories: mem.longTermMemories,
    recentEntities: mem.recentEntities,
    ragChunks,
  };
}

async function finalizeAndSaveMemoryNode(
  state: BrainGraphState
): Promise<Partial<BrainGraphState>> {
  const safeReply = sanitizeBrainReply(
    sanitizeHallucinatedWriteClaim(state.finalResponse, state.executedActions.length)
  );
  const ctx = state.execCtx;

  // Extract implicit/explicit Long-Term memories from user input (skip if workspace_agent already handled)
  const autoFacts =
    state.intent === "save_memory" || state.intent === "delete_memory"
      ? []
      : extractLongTermFacts(state.userInput);

  if (state.mode !== "chat" || !ctx?.supabase) {
    return {
      finalResponse: safeReply,
      memoriesSaved: [...state.memoriesSaved, ...autoFacts],
    };
  }

  const persisted = await saveTurnAndMemories({
    supabase: ctx.supabase,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    threadId: state.threadId,
    userMessage: state.userInput,
    assistantMessage: safeReply,
    agentUsed: state.agentLabel || "Brain Assistant",
    actionCards: state.executedActions,
    candidateFacts: autoFacts,
    existingHistory: state.shortTermHistory,
  });

  return {
    threadId: persisted.threadId || state.threadId,
    finalResponse: safeReply,
    memoriesSaved: [...state.memoriesSaved, ...persisted.savedMemories],
  };
}

function routeToSpecialist(state: BrainGraphState): string {
  switch (state.selectedAgent) {
    case "task_agent":
      return "task_agent";
    case "whiteboard_agent":
      return "whiteboard_agent";
    case "dashboard_agent":
      return "dashboard_agent";
    case "workspace_agent":
      return "workspace_agent";
    default:
      return "conversation_agent";
  }
}

// ---------------------------------------------------------------------------
// Compile Official LangGraph StateGraph (Singleton)
// ---------------------------------------------------------------------------

const checkpointer = new MemorySaver();

export const compiledBrainGraph = new StateGraph(BrainStateAnnotation)
  .addNode("loadMemory", loadMemoryNode)
  .addNode("supervisor", supervisorRouterNode)
  .addNode("task_agent", taskAgentNode)
  .addNode("whiteboard_agent", whiteboardAgentNode)
  .addNode("dashboard_agent", dashboardAgentNode)
  .addNode("workspace_agent", workspaceAgentNode)
  .addNode("conversation_agent", conversationAgentNode)
  .addNode("finalizeAndSaveMemory", finalizeAndSaveMemoryNode)
  .addEdge(START, "loadMemory")
  .addEdge("loadMemory", "supervisor")
  .addConditionalEdges("supervisor", routeToSpecialist, {
    task_agent: "task_agent",
    whiteboard_agent: "whiteboard_agent",
    dashboard_agent: "dashboard_agent",
    workspace_agent: "workspace_agent",
    conversation_agent: "conversation_agent",
  })
  .addEdge("task_agent", "finalizeAndSaveMemory")
  .addEdge("whiteboard_agent", "finalizeAndSaveMemory")
  .addEdge("dashboard_agent", "finalizeAndSaveMemory")
  .addEdge("workspace_agent", "finalizeAndSaveMemory")
  .addEdge("conversation_agent", "finalizeAndSaveMemory")
  .addEdge("finalizeAndSaveMemory", END)
  .compile({ checkpointer });

function buildInitialState(
  input: BrainRunInput,
  ctx?: BrainExecutionContext | null
): Partial<BrainGraphState> {
  const { uiModel, apiModel } = resolveModels(input.model);
  const history = input.history ?? [];
  return {
    userInput: (input.message || "").trim(),
    mode: input.mode ?? "chat",
    skillTitle: input.skillTitle ?? "",
    customSystemPrompt: input.systemPrompt ?? "",
    uiModel,
    apiModel,
    threadId: input.threadId ?? "",
    workspaceContext: input.workspaceContext ?? [],
    workspaceMeta: input.workspaceMeta ?? {},
    execCtx: ctx ?? null,
    shortTermHistory: history,
    recentEntities: extractRecentEntities(history, input.recentEntities ?? []),
    longTermMemories: input.longTermMemories ?? [],
    ragChunks: input.ragChunks ?? [],
    executedActions: [],
    memoriesSaved: [],
  };
}

function buildResultFromState(finalState: BrainGraphState): BrainRunResult {
  return {
    ok: true,
    connected: Boolean(finalState.connected),
    model: finalState.uiModel,
    apiModel: finalState.apiModel,
    reply: finalState.finalResponse,
    threadId: finalState.threadId,
    agentUsed: finalState.agentLabel || "Brain Assistant",
    selectedAgent: finalState.selectedAgent || "conversation_agent",
    intent: finalState.intent || "chat",
    actionCards: finalState.executedActions ?? [],
    memoriesSaved: finalState.memoriesSaved ?? [],
    guardReason: finalState.guardReason || "",
    ragSources: (finalState.ragChunks ?? []).slice(0, 4).map((c) => ({
      title: c.title,
      sourcePath: c.sourcePath ?? "",
    })),
  };
}

// ---------------------------------------------------------------------------
// Public Entry Point 1: Synchronous Execution (`runBrainSync`)
// ---------------------------------------------------------------------------

export async function runBrainSync(
  input: BrainRunInput,
  ctx?: BrainExecutionContext | null
): Promise<BrainRunResult> {
  const initial = buildInitialState(input, ctx);
  const threadKey = input.threadId || `ephemeral-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const finalState = (await compiledBrainGraph.invoke(initial, {
    configurable: { thread_id: threadKey },
  })) as BrainGraphState;

  return buildResultFromState(finalState);
}

// ---------------------------------------------------------------------------
// Public Entry Point 2: True Token-by-Token Streaming (`runBrainStream`)
// ---------------------------------------------------------------------------

export async function* runBrainStream(
  input: BrainRunInput,
  ctx?: BrainExecutionContext | null
): AsyncGenerator<BrainStreamEvent> {
  const initial = buildInitialState(input, ctx);
  let state: BrainGraphState = {
    userInput: initial.userInput ?? "",
    mode: initial.mode ?? "chat",
    skillTitle: initial.skillTitle ?? "",
    customSystemPrompt: initial.customSystemPrompt ?? "",
    uiModel: initial.uiModel ?? "gemini-3.5-flash-lite",
    apiModel: initial.apiModel ?? "gemini-3.5-flash-lite",
    threadId: initial.threadId ?? "",
    workspaceContext: initial.workspaceContext ?? [],
    workspaceMeta: initial.workspaceMeta ?? {},
    execCtx: initial.execCtx ?? null,
    shortTermHistory: initial.shortTermHistory ?? [],
    recentEntities: initial.recentEntities ?? [],
    threadSummary: "",
    longTermMemories: initial.longTermMemories ?? [],
    memoriesSaved: [],
    ragChunks: initial.ragChunks ?? [],
    selectedAgent: "conversation_agent",
    agentLabel: "Brain Assistant",
    intent: "chat",
    executedActions: [],
    connected: false,
    finalResponse: "",
    guardReason: "",
  };

  yield { type: "status", text: "Loading workspace context & memory..." };
  state = { ...state, ...(await loadMemoryNode(state)) };

  state = { ...state, ...(await supervisorRouterNode(state)) };
  const route = routeToSpecialist(state);

  // Branch A: Action Specialist Agents (execute real Supabase mutations, emit live Action Cards)
  if (route !== "conversation_agent") {
    yield { type: "status", text: `Running ${state.agentLabel}...` };
    let patch: Partial<BrainGraphState> = {};
    if (route === "task_agent") patch = await taskAgentNode(state);
    else if (route === "whiteboard_agent") patch = await whiteboardAgentNode(state);
    else if (route === "dashboard_agent") patch = await dashboardAgentNode(state);
    else if (route === "workspace_agent") patch = await workspaceAgentNode(state);

    state = { ...state, ...patch };
    state = { ...state, ...(await finalizeAndSaveMemoryNode(state)) };

    for (const card of state.executedActions as BrainActionCard[]) {
      yield { type: "action", card };
    }

    // Stream specialist reply smoothly in clean chunks
    const words = state.finalResponse.split(/(\s+)/);
    for (let i = 0; i < words.length; i += 6) {
      const piece = words.slice(i, i + 6).join("");
      if (piece) yield { type: "token", text: piece };
    }

    yield { type: "done", ...buildResultFromState(state) };
    return;
  }

  // Branch B: Conversational / RAG / Scope Guardrail -> TRUE live token-by-token `llm.stream()`!
  const { messages, outOfScope, topicHint } = buildConversationMessages(state);
  yield {
    type: "status",
    text: outOfScope
      ? "Checking workspace scope..."
      : state.ragChunks.length > 0
        ? `Synthesizing answer with ${state.ragChunks.length} knowledge excerpts...`
        : "Thinking with ClickUp Brain...",
  };

  let streamedText = "";
  let usedModel = state.apiModel;
  let connected = false;

  for await (const chunk of streamChatModel(messages, state.apiModel, outOfScope ? 0.85 : 0.55)) {
    connected = true;
    usedModel = chunk.usedModel;
    streamedText += chunk.piece;
    yield { type: "token", text: chunk.piece };
  }

  if (!streamedText.trim()) {
    const fallback = buildOfflineConversationReply(state, outOfScope, topicHint);
    streamedText = fallback;
    const words = fallback.split(/(\s+)/);
    for (let i = 0; i < words.length; i += 6) {
      const piece = words.slice(i, i + 6).join("");
      if (piece) yield { type: "token", text: piece };
    }
  }

  state = {
    ...state,
    apiModel: usedModel,
    connected,
    finalResponse: streamedText,
    guardReason: outOfScope ? "out_of_scope_redirect" : "",
    executedActions: [],
  };
  state = { ...state, ...(await finalizeAndSaveMemoryNode(state)) };

  yield { type: "done", ...buildResultFromState(state) };
}
