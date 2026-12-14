/**
 * Context-Aware Scope Guardrail (`lib/ai/brain/scope.ts`)
 * =======================================================
 *
 * Keeps ClickUp Brain focused on ClickUp, workspace operations, project management,
 * and team delivery WITHOUT ever using a single identical robotic canned refusal
 * and WITHOUT falsely rejecting valid ClickUp-contextualized questions!
 *
 * Examples:
 *   IN-SCOPE (answered fully & helpfully):
 *     - "How can I manage an SAP implementation project in ClickUp?"
 *     - "Create tasks for our SAP rollout"
 *     - "What are ClickUp's 8 task views?"
 *     - "Hi" / "Good morning" / "Thanks!" / "Make it shorter"
 *     - Follow-up turns when recent conversation history framed a ClickUp project
 *
 *   OUT-OF-SCOPE (polite, natural, varied 1–2 sentence redirection — NO essay!):
 *     - "Tell something about SAP"
 *     - "Explain quantum physics"
 *     - "Who won the 2022 World Cup?"
 *     - "How do I cook great pasta?"
 */

import crypto from "node:crypto";
import type { ActiveEntity, BrainChatTurn, BrainCitation, LongTermMemoryItem } from "./types";

const GREETING_OR_FOLLOWUP_RE =
  /^\s*(?:hi|hello|hey|howdy|good\s+(?:morning|afternoon|evening)|yo|sup|thanks?|thank\s+you|thx|ok|okay|got\s+it|cool|great|awesome|sure|yes|no|bye|help|what\s+can\s+you\s+do|tell\s+me\s+more|make\s+it\s+shorter|summarize\s+that|give\s+me\s+an?\s+example|point\s+\d+|more\s+details?)\b/i;

const IN_SCOPE_KEYWORDS_RE =
  /\b(clickup|click\s*up|workspace|space|spaces|folder|folders|list|lists|task|tasks|subtask|subtasks|checklist|checklists|todo|to-do|ticket|bug|issue|gantt|kanban|board|calendar|timeline|workload|table\s+view|team\s+view|saved\s+view|whiteboard|whiteboards|diagram|flowchart|canvas|mind\s*map|sticky\s+note|dashboard|dashboards|widget|widgets|kpi|burndown|velocity|analytics|doc|docs|document|wiki|prd|sop|runbook|notepad|sheet|sheets|form|forms|automation|automations|workflow|trigger|template|templates|skill|skills|brain|meeting|meetings|syncup|sync-up|standup|retro|retrospective|agenda|rsvp|goal|goals|okr|okrs|milestone|milestones|sprint|sprints|scrum|agile|backlog|roadmap|project|projects|plan|planning|schedule|scheduling|deadline|due\s+date|start\s+date|priority|priorities|urgent|estimate|time\s+track|timesheet|timesheets|planner|assign|assignee|assignees|member|members|team|teams|invite|invitation|rbac|role|owner|admin|employee|chat|channel|dm|post|posts|announcement|inbox|notification|notifications|reminder|reminders|artifact|artifacts|attachment|attachments|clip|clips|comment|comments|mention|memory|remember|forget|pricing|free\s+forever|migration\s+project|rollout|implementation\s+project|deliverable|deliverables|blocker|blockers|status\s+update|release\s+note|onboarding|launch\s+plan)\b/i;

const MEMORY_QUESTION_RE =
  /\b(remember|memor(?:y|ies)|what\s+did\s+i\s+(?:say|tell)|what\s+project\s+are\s+we|when\s+(?:does|is)\s+(?:my|our)\s+(?:team|sprint|launch|demo|meeting)|my\s+tasks|our\s+tasks)\b/i;

/**
 * System prompt fed to live `gemini-3.5-flash-lite` for out-of-scope prompts.
 * Generates natural, warm, varied 1–2 sentence redirections tailored to the topic
 * while refusing to write encyclopedia explanations or essays.
 */
export const SCOPE_REDIRECT_SYSTEM_PROMPT = `You are ClickUp Brain, a workspace and project-management AI assistant inside ClickUp.

The user just asked an off-topic question that is NOT related to ClickUp, their workspace, or project management.

Respond in EXACTLY 1 to 2 short, warm, natural sentences following these rules:
1. Do NOT explain, define, summarize, or answer the off-topic subject (no encyclopedia facts, no essays, no trivia answers).
2. Politely acknowledge the topic they mentioned and explain in natural, varied wording that you're built specifically to help with ClickUp and their workspace.
3. Offer ONE concrete, relevant way you can help inside ClickUp (for example: tracking a related project with tasks, building a Gantt schedule, drafting a Doc, or drawing a Whiteboard).
4. Vary your phrasing naturally — never sound robotic or repeat a rigid formula.
5. Never output raw citation brackets like [1] or raw UUIDs.`;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesWholeWord(haystackLower: string, needleLower: string): boolean {
  if (!needleLower) return false;
  const re = new RegExp(`(?<!\\w)${escapeRegex(needleLower)}(?!\\w)`);
  return re.test(haystackLower);
}

export function extractTopicHint(userInput: string): string {
  const text = (userInput || "").trim().replace(/[?!.\s]+$/, "");
  const patterns = [
    /^(?:tell\s+(?:me\s+)?something\s+about|tell\s+me\s+about|explain|what\s+is|what\s+are|who\s+is|who\s+won|describe|write\s+(?:a\s+)?(?:poem|essay|story)\s+about)\s+(.+)$/i,
    /^(?:how\s+do\s+i\s+cook|how\s+to\s+make|recipe\s+for)\s+(.+)$/i,
  ];
  for (const pat of patterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      const topic = m[1].trim().replace(/^["'.,!?]+|["'.,!?]+$/g, "");
      if (topic) return topic.slice(0, 60);
    }
  }
  return text.slice(0, 50) || "that topic";
}

/**
 * Evaluate whether a prompt is IN-SCOPE (ClickUp, workspace, PM, memory, or contextual follow-up)
 * or OUT-OF-SCOPE (unrelated general knowledge / trivia / essays).
 *
 * Uses whole-word boundary matching for workspace entities so a short task title
 * like `"AI"` NEVER falsely matches `"explain"`!
 */
export function evaluateScope(params: {
  userInput: string;
  shortTermHistory?: BrainChatTurn[];
  recentEntities?: ActiveEntity[];
  workspaceContext?: BrainCitation[];
  longTermMemories?: LongTermMemoryItem[];
}): { inScope: boolean; topicHint: string } {
  const text = (params.userInput || "").trim();
  if (!text) return { inScope: true, topicHint: "" };

  const lower = text.toLowerCase();

  // 1. Greetings, acknowledgements, ClickUp/PM keywords & memory recall
  if (GREETING_OR_FOLLOWUP_RE.test(text)) return { inScope: true, topicHint: "" };
  if (IN_SCOPE_KEYWORDS_RE.test(text)) return { inScope: true, topicHint: "" };
  if (MEMORY_QUESTION_RE.test(text)) return { inScope: true, topicHint: "" };

  // 2. Whole-word match against active thread entities & workspace items
  for (const ent of params.recentEntities ?? []) {
    const title = String(ent.title ?? "").trim().toLowerCase();
    if (title.length >= 2 && matchesWholeWord(lower, title)) {
      return { inScope: true, topicHint: "" };
    }
  }

  for (const item of (params.workspaceContext ?? []).slice(0, 20)) {
    const title = String(item.title ?? "").trim().toLowerCase();
    if (title.length >= 3 && matchesWholeWord(lower, title)) {
      return { inScope: true, topicHint: "" };
    }
  }

  // 3. Questions referencing saved Long-Term memories
  const stop = new Set(["what", "when", "where", "tell", "about", "something", "explain"]);
  const memTokens = (lower.match(/[a-z0-9]{4,}/g) ?? []).filter((t) => !stop.has(t));
  if (memTokens.length > 0 && (text.includes("?") || lower.includes("my ") || lower.includes("our "))) {
    for (const mem of (params.longTermMemories ?? []).slice(0, 12)) {
      const content = String(mem.content ?? "").toLowerCase();
      if (memTokens.some((tok) => content.includes(tok))) {
        return { inScope: true, topicHint: "" };
      }
    }
  }

  // 4. Conversational continuity: recent turns already framed the SAME topic inside ClickUp
  const recentUserMsgs = (params.shortTermHistory ?? [])
    .slice(-6)
    .filter((m) => m.role === "user")
    .map((m) => String(m.content ?? ""));
  if (recentUserMsgs.length > 0) {
    const ignore = new Set([
      "tell", "something", "about", "what", "when", "where", "who", "how", "why",
      "explain", "the", "and", "for", "with", "that", "this",
    ]);
    const topicTokens = (lower.match(/[a-z0-9]{3,}/g) ?? []).filter((t) => !ignore.has(t));
    for (const prev of recentUserMsgs.slice(-3)) {
      const prevLower = prev.toLowerCase();
      if (IN_SCOPE_KEYWORDS_RE.test(prev) || prevLower.includes("launching") || prevLower.includes("project")) {
        if (topicTokens.some((tok) => prevLower.includes(tok))) {
          return { inScope: true, topicHint: "" };
        }
      }
    }
  }

  return { inScope: false, topicHint: extractTopicHint(text) };
}

/**
 * Varied, topic-personalized offline redirect used ONLY when `GEMINI_API_KEY` is unset.
 * Uses a deterministic SHA-256 hash so different off-topic queries always pick distinct phrasing.
 */
export function buildOfflineScopeRedirect(userInput: string, topicHint: string): string {
  const topic = (topicHint || extractTopicHint(userInput)).trim();
  const templates = [
    `I'm focused specifically on ClickUp and your workspace, so I don't cover general overviews of **${topic}**. If you're managing a project or tasks related to ${topic} here, I'd be happy to set up a task list, Gantt schedule, or Doc for it!`,
    `General topics like **${topic}** are outside my lane—I'm built to help you plan, organize, and automate work inside ClickUp. Want me to spin up a project board, whiteboard diagram, or sprint timeline for your team instead?`,
    `I can't dive into **${topic}** as a general subject since I'm tailored strictly for ClickUp and workspace productivity. That said, if you need to organize deliverables, deadlines, or team workflows around ${topic}, just say the word!`,
    `My focus is strictly ClickUp workflows and your workspace rather than standalone explanations of **${topic}**. Let me know if you'd like to turn an initiative into prioritized tasks, a dashboard, or a team meeting.`,
  ];
  const hash = crypto.createHash("sha256").update(topic.toLowerCase()).digest();
  const idx = hash.readUInt32BE(0) % templates.length;
  return templates[idx];
}
