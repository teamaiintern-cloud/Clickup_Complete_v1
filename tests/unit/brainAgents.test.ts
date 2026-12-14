/**
 * @jest-environment node
 *
 * Comprehensive Unit Test Suite for ClickUp Brain TypeScript LangGraph Engine
 * (`lib/ai/brain/`):
 *   - Natural-language date, range, typo & duration parsing (15+ tricky cases)
 *   - Strictly newest-first active entity ordering & non-mutating deduplication
 *   - Supervisor multi-turn routing (Gantt, retry/correction, pronoun follow-ups, CRUD)
 *   - Smart Context-Aware Scope Guardrail (whole-word entity matching, varied redirects)
 *   - Anti-hallucination write-claim sanitization & UUID/[1] output cleanup
 *   - Task Agent end-to-end Turn 1 + Turn 2 + anti-silent-no-op date guard
 */

import {
  buildOfflineScopeRedirect,
  classifyIntent,
  evaluateScope,
  extractLongTermFacts,
  extractRecentEntities,
  getLatestEntity,
  getModelFallbackChain,
  parseDateRangeIso,
  parseDurationMinutes,
  parseNaturalDateIso,
  parseTaskRequest,
  resolveModels,
  sanitizeBrainReply,
  sanitizeHallucinatedWriteClaim,
  shouldQueryKnowledgeBase,
  taskAgentNode,
  toLocalDateString,
  validateIsoDateString,
  type ActiveEntity,
  type BrainChatTurn,
  type BrainExecutionContext,
} from "@/lib/ai/brain";
import { invalidateWorkspaceActionCaches } from "@/lib/ai/cacheInvalidation";
import type { QueryClient } from "@tanstack/react-query";

// Fixed reference date matching our Monday 2026-12-14 test baseline
const REF_MON = new Date(2026, 11, 14, 12, 0, 0, 0);

describe("1. Date, Range, Typo & Time-Estimate Parser (`lib/ai/brain/dateParser.ts`)", () => {
  it("parses exact Turn 1 glued typo: 'itstart today and its deadline is after 3 days'", () => {
    const res = parseDateRangeIso(
      "Update my recently made task that itstart today and its deadline is after 3 days",
      REF_MON
    );
    expect(res.startDateIso).toBe("2026-12-14T12:00:00.000Z");
    expect(res.dueDateIso).toBe("2026-12-17T12:00:00.000Z");
  });

  it("parses exact Turn 2 day-first date: '18 december' -> 2026-12-18T12:00:00.000Z", () => {
    const parsed = parseTaskRequest("Make this due date to 18 december", REF_MON);
    expect(parsed.startDateIso).toBeNull();
    expect(parsed.dueDateIso).toBe("2026-12-18T12:00:00.000Z");
  });

  it("parses day-first variants: '18th dec', '18 Dec 2026', '5th of January 2027'", () => {
    expect(parseNaturalDateIso("18th dec", REF_MON)).toBe("2026-12-18T12:00:00.000Z");
    expect(parseNaturalDateIso("18 Dec 2026", REF_MON)).toBe("2026-12-18T12:00:00.000Z");
    expect(parseNaturalDateIso("5th of January 2027", REF_MON)).toBe("2027-01-05T12:00:00.000Z");
  });

  it("parses month-first variants: 'December 18', 'Dec 22nd', 'Jan 3, 2027'", () => {
    expect(parseNaturalDateIso("December 18", REF_MON)).toBe("2026-12-18T12:00:00.000Z");
    expect(parseNaturalDateIso("Dec 22nd", REF_MON)).toBe("2026-12-22T12:00:00.000Z");
    expect(parseNaturalDateIso("Jan 3, 2027", REF_MON)).toBe("2027-01-03T12:00:00.000Z");
  });

  it("parses numeric slash dates and ISO dates cleanly", () => {
    expect(parseNaturalDateIso("18/12", REF_MON)).toBe("2026-12-18T12:00:00.000Z");
    expect(parseNaturalDateIso("18/12/2026", REF_MON)).toBe("2026-12-18T12:00:00.000Z");
    expect(parseNaturalDateIso("2026-12-25", REF_MON)).toBe("2026-12-25T12:00:00.000Z");
  });

  it("parses relative offsets: 'after 3 days', 'in 5 days', '2 days later', 'in 2 weeks'", () => {
    expect(parseNaturalDateIso("after 3 days", REF_MON)).toBe("2026-12-17T12:00:00.000Z");
    expect(parseNaturalDateIso("in 5 days", REF_MON)).toBe("2026-12-19T12:00:00.000Z");
    expect(parseNaturalDateIso("2 days later", REF_MON)).toBe("2026-12-16T12:00:00.000Z");
    expect(parseNaturalDateIso("in 2 weeks", REF_MON)).toBe("2026-12-28T12:00:00.000Z");
  });

  it("parses multi-day Gantt spans: 'from tomorrow evening till 3 days'", () => {
    const res = parseDateRangeIso(
      "Make a gantt chart for this task that runs from tomorrow evening till 3 days",
      REF_MON
    );
    expect(res.startDateIso).toBe("2026-12-15T12:00:00.000Z");
    expect(res.dueDateIso).toBe("2026-12-18T12:00:00.000Z");
  });

  it("parses explicit start + due date pair: 'start tomorrow, due 18 december'", () => {
    const res = parseDateRangeIso("start tomorrow, due 18 december", REF_MON);
    expect(res.startDateIso).toBe("2026-12-15T12:00:00.000Z");
    expect(res.dueDateIso).toBe("2026-12-18T12:00:00.000Z");
  });

  it("parses 'Make a new task for tomorrow named AI' with title='AI' and dueDate=tomorrow", () => {
    const parsed = parseTaskRequest("Make a new task for tomorrow named AI", REF_MON);
    expect(parsed.title).toBe("AI");
    expect(parsed.dueDateIso).toBe("2026-12-15T12:00:00.000Z");
    expect(parsed.startDateIso).toBeNull();
  });

  it("NEVER leaks 'starts today' into dueDate when no deadline is specified", () => {
    const parsed = parseTaskRequest("Update task Alpha so it starts today", REF_MON);
    expect(parsed.startDateIso).toBe("2026-12-14T12:00:00.000Z");
    expect(parsed.dueDateIso).toBeNull();
  });

  it("rejects impossible calendar dates like Feb 31 and garbage strings cleanly", () => {
    expect(parseNaturalDateIso("31 February 2026", REF_MON)).toBeNull();
    expect(validateIsoDateString("2026-02-31")).toBeNull();
    expect(validateIsoDateString("2026-12-18")).toBe("2026-12-18");
    expect(parseNaturalDateIso("someday blurg", REF_MON)).toBeNull();
  });

  it("parses time estimates cleanly to minutes", () => {
    expect(parseDurationMinutes("30m")).toBe(30);
    expect(parseDurationMinutes("2h")).toBe(120);
    expect(parseDurationMinutes("1h 30m")).toBe(90);
    expect(parseDurationMinutes("1d")).toBe(480);
  });

  it("formats local dates without UTC drift", () => {
    expect(toLocalDateString(REF_MON)).toBe("2026-12-14");
  });
});

describe("2. Strict Entity Ordering & Memory (`lib/ai/brain/memory.ts`)", () => {
  it("extractRecentEntities preserves STRICTLY newest-first order without mutating inputs", () => {
    const history: BrainChatTurn[] = [
      {
        role: "assistant",
        content: "Created AI",
        action_cards: [{ entityId: "id-ai", entityType: "task", title: "AI", href: "/w/l/1" }],
      },
      {
        role: "assistant",
        content: "Updated AI Builder",
        action_cards: [
          { entityId: "id-builder", entityType: "task", title: "AI Builder", href: "/w/l/1" },
        ],
      },
    ];
    const snapshot = JSON.stringify(history);
    const entities = extractRecentEntities(history);
    expect(JSON.stringify(history)).toBe(snapshot);
    expect(entities[0].entityId).toBe("id-builder");
    expect(entities[0].title).toBe("AI Builder");
    expect(entities[1].entityId).toBe("id-ai");
  });

  it("deduplicates repeated edits keeping the LATEST occurrence at Index 0", () => {
    const history: BrainChatTurn[] = [
      {
        role: "assistant",
        content: "Created Alpha",
        action_cards: [{ entityId: "id-alpha", entityType: "task", title: "Alpha" }],
      },
      {
        role: "assistant",
        content: "Created Beta",
        action_cards: [{ entityId: "id-beta", entityType: "task", title: "Beta" }],
      },
      {
        role: "assistant",
        content: "Updated Alpha",
        action_cards: [{ entityId: "id-alpha", entityType: "task", title: "Alpha" }],
      },
    ];
    const entities = extractRecentEntities(history);
    expect(entities.map((e) => e.entityId)).toEqual(["id-alpha", "id-beta"]);
    expect(getLatestEntity(entities, "task")?.entityId).toBe("id-alpha");
  });

  it("skips deleted entities in getLatestEntity", () => {
    const entities: ActiveEntity[] = [
      { entityType: "task", entityId: "id-del", title: "Deleted", href: "", status: "deleted" },
      { entityType: "task", entityId: "id-ok", title: "Active", href: "", status: "active" },
    ];
    expect(getLatestEntity(entities, "task")?.entityId).toBe("id-ok");
  });

  it("extracts explicit and implicit Long-Term Memory facts", () => {
    const explicit = extractLongTermFacts("Remember that our sprint demos run on Thursdays at 2 PM.");
    expect(explicit).toHaveLength(1);
    expect(explicit[0].scope).toBe("workspace");
    expect(explicit[0].importance).toBe(5);

    const implicit = extractLongTermFacts("I always prefer bullet summaries with due dates.");
    expect(implicit).toHaveLength(1);
    expect(implicit[0].scope).toBe("user");

    expect(extractLongTermFacts("When are our sprint demos?")).toHaveLength(0);
  });
});

describe("3. Context-Aware Supervisor Routing (`lib/ai/brain/agents/supervisor.ts`)", () => {
  const activeTaskEntity: ActiveEntity[] = [
    { entityType: "task", entityId: "t-1", title: "AI Builder", href: "/w/l/1", status: "active" },
  ];

  it("routes Turn 1 'Update my recently made task...' to task_agent update_task", () => {
    const r = classifyIntent({
      userInput: "Update my recently made task that itstart today and its deadline is after 3 days",
    });
    expect(r.selectedAgent).toBe("task_agent");
    expect(r.intent).toBe("update_task");
  });

  it("routes Turn 2 'Make this due date to 18 december' to task_agent update_task", () => {
    const r = classifyIntent({
      userInput: "Make this due date to 18 december",
      recentEntities: activeTaskEntity,
    });
    expect(r.selectedAgent).toBe("task_agent");
    expect(r.intent).toBe("update_task");
  });

  it("routes Gantt timeline scheduling to task_agent schedule_gantt (NEVER search!)", () => {
    const r = classifyIntent({
      userInput: "Make a gantt chart for this task that runs from tomorrow evening till 3 days",
      recentEntities: activeTaskEntity,
    });
    expect(r.selectedAgent).toBe("task_agent");
    expect(r.intent).toBe("schedule_gantt");
  });

  it("routes retry/correction follow-ups ('Do this for the above task', 'It is still not done, do it') to task_agent", () => {
    const history: BrainChatTurn[] = [
      { role: "user", content: "Schedule AI Builder from tomorrow till 3 days" },
    ];
    for (const phrase of [
      "Do this for the above task you just made",
      "It is still not done, do it",
      "It is not scheduled accordingly",
    ]) {
      const r = classifyIntent({
        userInput: phrase,
        recentEntities: activeTaskEntity,
        shortTermHistory: history,
      });
      expect(r.selectedAgent).toBe("task_agent");
    }
  });

  it("routes Whiteboard create, upgrade, rename, and delete cleanly", () => {
    const wbEntities: ActiveEntity[] = [
      { entityType: "whiteboard", entityId: "wb-1", title: "System Architecture", href: "", status: "active" },
    ];
    expect(classifyIntent({ userInput: "Create a System Architecture whiteboard with API and DB" })).toEqual({
      selectedAgent: "whiteboard_agent",
      intent: "create_whiteboard",
    });
    expect(
      classifyIntent({
        userInput: "Upgrade it by adding a Redis Cache node connected to API",
        recentEntities: wbEntities,
      })
    ).toEqual({
      selectedAgent: "whiteboard_agent",
      intent: "upgrade_whiteboard",
    });
    expect(
      classifyIntent({
        userInput: "Rename that whiteboard to Production Architecture v2",
        recentEntities: wbEntities,
      })
    ).toEqual({
      selectedAgent: "whiteboard_agent",
      intent: "rename_whiteboard",
    });
  });

  it("routes Dashboard create and widget additions cleanly", () => {
    const dbEntities: ActiveEntity[] = [
      { entityType: "dashboard", entityId: "db-1", title: "Sprint Overview", href: "", status: "active" },
    ];
    expect(classifyIntent({ userInput: "Create a Sprint Overview dashboard" })).toEqual({
      selectedAgent: "dashboard_agent",
      intent: "create_dashboard",
    });
    expect(
      classifyIntent({
        userInput: "Add a Priority Breakdown chart widget to it",
        recentEntities: dbEntities,
      })
    ).toEqual({
      selectedAgent: "dashboard_agent",
      intent: "add_dashboard_widgets",
    });
  });

  it("routes Meetings, Docs, Goals, Automations & Memory commands to workspace_agent", () => {
    expect(classifyIntent({ userInput: "Schedule a meeting called Sprint Demo tomorrow" }).selectedAgent).toBe(
      "workspace_agent"
    );
    expect(classifyIntent({ userInput: "Create a doc called Q4 Release Runbook" }).selectedAgent).toBe(
      "workspace_agent"
    );
    expect(classifyIntent({ userInput: "Create a goal called Ship 99.9% Uptime" }).selectedAgent).toBe(
      "workspace_agent"
    );
    expect(classifyIntent({ userInput: "Create an automation when task status changes to Done" }).selectedAgent).toBe(
      "workspace_agent"
    );
    expect(classifyIntent({ userInput: "Remember that my team ships every Thursday" })).toEqual({
      selectedAgent: "workspace_agent",
      intent: "save_memory",
    });
  });

  it("keeps 'How do I...' questions in conversation_agent", () => {
    const r = classifyIntent({ userInput: "How do I create a task with subtasks in ClickUp?" });
    expect(r.selectedAgent).toBe("conversation_agent");
    expect(r.intent).toBe("howto");
  });

  it("prevents short task title 'AI' from hijacking 'Explain quantum physics' via whole-word matching", () => {
    const r = classifyIntent({
      userInput: "Explain quantum physics",
      recentEntities: [{ entityType: "task", entityId: "t-ai", title: "AI", href: "", status: "active" }],
    });
    expect(r.selectedAgent).toBe("conversation_agent");
  });
});

describe("4. Smart Context-Aware Scope Guardrail (`lib/ai/brain/scope.ts`)", () => {
  it("flags general off-topic queries (SAP, quantum physics, World Cup, pasta) as out-of-scope", () => {
    for (const q of [
      "Tell something about SAP",
      "Explain quantum physics",
      "Who won the 2022 World Cup?",
      "How do I cook great pasta?",
    ]) {
      const res = evaluateScope({
        userInput: q,
        recentEntities: [{ entityType: "task", entityId: "t-ai", title: "AI", href: "", status: "active" }],
      });
      expect(res.inScope).toBe(false);
    }
  });

  it("allows ClickUp-contextualized cross-domain prompts & greetings as IN-SCOPE", () => {
    for (const q of [
      "How can I manage an SAP implementation project in ClickUp?",
      "Create tasks for our SAP rollout",
      "What are ClickUp's 8 task views?",
      "Hi",
      "Make it shorter",
    ]) {
      expect(evaluateScope({ userInput: q }).inScope).toBe(true);
    }
  });

  it("produces varied, non-identical topic-aware offline redirects", () => {
    const r1 = buildOfflineScopeRedirect("Tell something about SAP", "SAP");
    const r2 = buildOfflineScopeRedirect("Explain quantum physics", "quantum physics");
    expect(r1).not.toEqual(r2);
    expect(r1).toContain("SAP");
    expect(r2).toContain("quantum physics");
  });
});

describe("5. Anti-Hallucination, Model Config & RAG Helpers", () => {
  it("blocks hallucinated 'Done' / 'I've updated' claims when 0 actions executed", () => {
    const blocked = sanitizeHallucinatedWriteClaim("I've updated the timeline for your AI Builder task!", 0);
    expect(blocked.toLowerCase()).toContain("didn't run a workspace update");

    const allowed = sanitizeHallucinatedWriteClaim("I've updated the timeline for your AI Builder task!", 1);
    expect(allowed).toContain("I've updated");
  });

  it("strips stray [1] citation brackets and raw UUIDs cleanly", () => {
    const cleaned = sanitizeBrainReply(
      "Task Launch API [1] (550e8400-e29b-41d4-a716-446655440000) is ready [2]."
    );
    expect(cleaned).not.toContain("[1]");
    expect(cleaned).not.toContain("[2]");
    expect(cleaned).not.toContain("550e8400");
    expect(cleaned).toContain("Task Launch API");
  });

  it("resolves gemini-3.5-flash-lite with clean Lite failover chain", () => {
    delete process.env.GEMINI_MODEL;
    expect(resolveModels("gemini-3.5-flash-lite")).toEqual({
      uiModel: "gemini-3.5-flash-lite",
      apiModel: "gemini-3.5-flash-lite",
    });
    expect(getModelFallbackChain("gemini-3.5-flash-lite")).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash-lite",
    ]);
  });

  it("skips unnecessary RAG queries on greetings", () => {
    expect(shouldQueryKnowledgeBase("Hi")).toBe(false);
    expect(shouldQueryKnowledgeBase("ok")).toBe(false);
    expect(shouldQueryKnowledgeBase("What are ClickUp's 8 task views?")).toBe(true);
  });
});

describe("6. Task Agent Guardrails & Cache Invalidation", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  afterEach(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  it("refuses silent no-op date updates when a date string is unparseable", async () => {
    delete process.env.GEMINI_API_KEY;
    const mockCtx: BrainExecutionContext = {
      supabase: {} as BrainExecutionContext["supabase"],
      workspaceId: "550e8400-e29b-41d4-a716-446655440001",
      userId: "550e8400-e29b-41d4-a716-446655440002",
      role: "owner",
      roleLabel: "Owner",
    };
    const out = await taskAgentNode({
      userInput: "Change this due date to 31 February",
      mode: "chat",
      skillTitle: "",
      customSystemPrompt: "",
      uiModel: "gemini-3.5-flash-lite",
      apiModel: "gemini-3.5-flash-lite",
      threadId: "",
      workspaceContext: [],
      workspaceMeta: {},
      execCtx: mockCtx,
      shortTermHistory: [],
      recentEntities: [
        { entityType: "task", entityId: "550e8400-e29b-41d4-a716-446655440009", title: "Task Beta", href: "", status: "active" },
      ],
      threadSummary: "",
      longTermMemories: [],
      memoriesSaved: [],
      ragChunks: [],
      selectedAgent: "task_agent",
      agentLabel: "Task Agent",
      intent: "update_task",
      executedActions: [],
      connected: false,
      finalResponse: "",
      guardReason: "",
    });
    expect(out.executedActions).toEqual([]);
    expect(out.finalResponse?.toLowerCase()).toContain("couldn't clearly parse");
  });

  it("invalidates ALL task-view React Query caches when a Task Action Card arrives", async () => {
    const invalidated: string[] = [];
    const mockClient = {
      invalidateQueries: jest.fn(async ({ queryKey }: { queryKey: string[] }) => {
        invalidated.push(queryKey[0]);
      }),
    } as unknown as QueryClient;

    await invalidateWorkspaceActionCaches(mockClient, "ws-123", [{ entityType: "task", entityId: "t-1" }]);

    for (const key of [
      "tasks",
      "task",
      "workspaceTasks",
      "myTasks",
      "myWork",
      "assignedToMe",
      "homeTasks",
      "user2task",
      "spaceOverview",
      "folderOverview",
      "allWorkspaceTasksRollup",
      "hierarchy",
    ]) {
      expect(invalidated).toContain(key);
    }
  });
});
