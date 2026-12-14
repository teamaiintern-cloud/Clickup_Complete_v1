/**
 * Conversational, RAG & Scope-Guardrail Agent (`lib/ai/brain/agents/conversationAgent.ts`)
 * ========================================================================================
 *
 * Handles:
 *   1. Smart Context-Aware Scope Guardrail (polite, varied 1–2 sentence redirects for
 *      off-topic queries like general SAP essays or physics trivia — zero static canned wall).
 *   2. Workspace-grounded Q&A combining live workspace citations + Short-Term Memory +
 *      Long-Term Memory + Supabase `pgvector` ClickUp Knowledge Base chunks.
 *   3. ClickUp AI Skills (`skill`), Summarize (`summarize`), Writer (`writer`), and
 *      AI Fields (`fields`) modes.
 *   4. Hard Anti-Hallucination Grounding: `conversation_agent` has NO write tools and
 *      MUST NEVER claim "Done" / "I've updated" / "I've created" / "I've deleted".
 */

import { AIMessage, HumanMessage, SystemMessage, type BaseMessage } from "@langchain/core/messages";
import { invokeChatModel } from "../config";
import {
  findMatchingMemoryOrHistory,
  formatActiveEntitiesBlock,
  formatMemoryPromptBlock,
} from "../memory";
import { formatRagPromptBlock } from "../rag";
import {
  SCOPE_REDIRECT_SYSTEM_PROMPT,
  buildOfflineScopeRedirect,
  evaluateScope,
} from "../scope";
import type { BrainGraphState } from "../state";
import type { BrainCitation } from "../types";

const BASE_SYSTEM_PROMPT = `You are ClickUp Brain, an intelligent, natural, concise AI teammate built directly inside ClickUp.

Core guidelines:
- Answer questions about ClickUp features, the user's workspace, projects, tasks, docs, whiteboards, dashboards, sprints, automations, roles/RBAC, and team delivery directly and helpfully.
- Ground answers in the supplied Workspace Context, Active Conversation Entities, Long-Term Memory, and ClickUp Knowledge Base excerpts whenever relevant.
- Keep responses well-structured, practical, and easy to scan (short paragraphs or bullet points).
- NEVER emit raw numeric citation brackets like [1] or [2], raw JSON, or internal UUIDs.
- CRITICAL HONESTY RULE: You are in read-only conversational mode and have NOT created, updated, scheduled, or deleted any workspace records in this turn. NEVER claim "Done", "I've updated", "I've created", "I've scheduled", or "I've deleted". If the user wants a record created or modified, guide them cleanly on the exact task/board/dashboard detail needed.`;

const HALLUCINATED_WRITE_RE =
  /^\s*(?:done[!.]*|all\s+done[!.]*|i(?:'ve|\s+have)\s+(?:just\s+)?(?:created|updated|scheduled|rescheduled|deleted|removed|moved|renamed|assigned)\s+(?:the\s+|your\s+)?(?:task|whiteboard|dashboard|doc|meeting|goal|automation|timeline))/i;

/**
 * Strip/prevent any false claim that a write succeeded when `executedActions.length === 0`.
 */
export function sanitizeHallucinatedWriteClaim(reply: string, executedActionsCount: number): string {
  const clean = (reply || "").trim();
  if (executedActionsCount > 0 || !clean) return clean;
  if (HALLUCINATED_WRITE_RE.test(clean)) {
    return "I didn't run a workspace update on that turn because I couldn't confirm the exact target or parameters. Tell me the task name and exact change (for example, `Update AI Builder start today and due in 3 days`), and I'll execute it directly and show you the Action Card.";
  }
  return clean;
}

function formatWorkspaceContextBlock(citations: BrainCitation[]): string {
  if (!citations || citations.length === 0) return "";
  const lines = ["Live Workspace Context:"];
  for (const c of citations.slice(0, 14)) {
    const kind = c.type.charAt(0).toUpperCase() + c.type.slice(1);
    lines.push(`- ${kind}: ${c.title}${c.meta ? ` (${c.meta})` : ""}`);
  }
  return lines.join("\n");
}

/**
 * Build the complete LangChain message array for both synchronous (`invokeChatModel`)
 * and true token-by-token streaming (`streamChatModel`) execution!
 */
export function buildConversationMessages(state: BrainGraphState): {
  messages: BaseMessage[];
  outOfScope: boolean;
  topicHint: string;
} {
  const mode = state.mode || "chat";
  const userInput = (state.userInput || "").trim();

  // Only enforce out-of-scope redirection in interactive `chat` mode (never block Summarize/Skills/Writer)
  if (mode === "chat") {
    const scope = evaluateScope({
      userInput,
      shortTermHistory: state.shortTermHistory,
      recentEntities: state.recentEntities,
      workspaceContext: state.workspaceContext,
      longTermMemories: state.longTermMemories,
    });
    if (!scope.inScope) {
      return {
        outOfScope: true,
        topicHint: scope.topicHint,
        messages: [
          new SystemMessage(SCOPE_REDIRECT_SYSTEM_PROMPT),
          new HumanMessage(userInput),
        ],
      };
    }
  }

  const systemParts: string[] = [BASE_SYSTEM_PROMPT];

  if (mode === "skill" && state.skillTitle) {
    systemParts.push(`Active ClickUp AI Skill: "${state.skillTitle}". Follow the skill instructions thoroughly.`);
  } else if (mode === "summarize") {
    systemParts.push("Task: Provide a crisp executive summary highlighting key decisions, owners, blockers, and next steps.");
  } else if (mode === "writer") {
    systemParts.push("Task: Draft clear, publication-ready business writing tailored for a ClickUp Doc or team update.");
  } else if (mode === "fields") {
    systemParts.push("Task: Extract structured key takeaways, risks, and action items cleanly.");
  }

  if (state.customSystemPrompt) {
    systemParts.push(`Additional Instructions:\n${state.customSystemPrompt}`);
  }

  const wsName = state.workspaceMeta.workspaceName || "ClickUp Workspace";
  const roleLabel = state.workspaceMeta.userRole || state.execCtx?.roleLabel || "Member";
  systemParts.push(`Current Workspace: ${wsName} (Caller Role: ${roleLabel})`);

  const entityBlock = formatActiveEntitiesBlock(state.recentEntities);
  if (entityBlock) systemParts.push(entityBlock);

  const memBlock = formatMemoryPromptBlock(state.longTermMemories, state.threadSummary);
  if (memBlock) systemParts.push(memBlock);

  const wsBlock = formatWorkspaceContextBlock(state.workspaceContext);
  if (wsBlock) systemParts.push(wsBlock);

  const ragBlock = formatRagPromptBlock(state.ragChunks);
  if (ragBlock) systemParts.push(ragBlock);

  const messages: BaseMessage[] = [new SystemMessage(systemParts.join("\n\n"))];

  for (const turn of state.shortTermHistory.slice(-10)) {
    const content = (turn.content || "").trim();
    if (!content) continue;
    if (turn.role === "assistant") messages.push(new AIMessage(content));
    else messages.push(new HumanMessage(content));
  }

  messages.push(new HumanMessage(userInput || "Hello"));
  return { messages, outOfScope: false, topicHint: "" };
}

/** Deterministic, grounded offline fallback when `GEMINI_API_KEY` is unavailable. */
export function buildOfflineConversationReply(state: BrainGraphState, outOfScope: boolean, topicHint: string): string {
  const userInput = (state.userInput || "").trim();
  if (outOfScope) {
    return buildOfflineScopeRedirect(userInput, topicHint);
  }

  if (/^\s*(hi|hello|hey|good\s+(?:morning|afternoon|evening))\b/i.test(userInput)) {
    return "Hi! I'm **ClickUp Brain** — ask me to create or schedule tasks, draw a Whiteboard diagram, build a Dashboard, summarize workspace updates, or answer any ClickUp question.";
  }

  if (state.mode === "skill") {
    const heading = state.skillTitle || "ClickUp AI Skill";
    const ctxLines = state.workspaceContext
      .slice(0, 6)
      .map((c) => `- **${c.title}** (${c.type}${c.meta ? ` · ${c.meta}` : ""})`)
      .join("\n");
    return `**${heading}**\n${ctxLines ? `\nWorkspace context analyzed:\n${ctxLines}\n` : ""}\n- Ready to execute **${heading}** on your live workspace.\n- Tip: Configure \`GEMINI_API_KEY\` for full live Gemini synthesis.`;
  }

  if (state.mode === "summarize") {
    const snippet = userInput.slice(0, 320);
    return `**Summary**\n- Key focus: ${snippet}${userInput.length > 320 ? "..." : ""}\n- Workspace context items reviewed: **${state.workspaceContext.length}**.\n- Tip: Configure \`GEMINI_API_KEY\` for full live Gemini synthesis.`;
  }

  // Check Long-Term Memory / Short-Term History first
  const memHits = findMatchingMemoryOrHistory(
    userInput,
    state.shortTermHistory,
    state.longTermMemories
  );
  if (memHits.length > 0) {
    return `Here's what I have in memory for you:\n${memHits.map((m) => `- ${m}`).join("\n")}`;
  }

  // Check retrieved pgvector RAG knowledge chunks
  if (state.ragChunks.length > 0) {
    const top = state.ragChunks.slice(0, 3);
    return top.map((c) => `**${c.title}**\n${c.content.slice(0, 360)}`).join("\n\n");
  }

  // Check Workspace Context
  if (state.workspaceContext.length > 0) {
    const preview = state.workspaceContext
      .slice(0, 5)
      .map((c) => `- **${c.title}** (${c.type}${c.meta ? ` · ${c.meta}` : ""})`)
      .join("\n");
    return `Here is what's currently active in your workspace:\n${preview}\n\nTell me if you'd like me to create or update a task, schedule a Gantt timeline, or build a Whiteboard or Dashboard.`;
  }

  return "I'm ready to help with your ClickUp workspace! You can ask me to create or update tasks with Start & Due dates, build a Whiteboard diagram, create a Dashboard, schedule a Meeting, or recall saved team conventions.";
}

/** LangGraph Node: `conversation_agent` */
export async function conversationAgentNode(
  state: BrainGraphState
): Promise<Partial<BrainGraphState>> {
  const { messages, outOfScope, topicHint } = buildConversationMessages(state);
  const { reply, usedModel } = await invokeChatModel(
    messages,
    state.apiModel,
    outOfScope ? 0.85 : 0.55
  );

  const rawText = reply || buildOfflineConversationReply(state, outOfScope, topicHint);
  const safeReply = sanitizeHallucinatedWriteClaim(rawText, 0);

  return {
    agentLabel: "Brain Assistant",
    finalResponse: safeReply,
    apiModel: usedModel,
    connected: Boolean(reply),
    guardReason: outOfScope ? "out_of_scope_redirect" : "",
    executedActions: [],
  };
}
