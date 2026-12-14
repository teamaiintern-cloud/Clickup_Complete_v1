/**
 * @jest-environment node
 */
import { runBrainStream, runBrainSync } from "@/lib/ai/brain";

jest.setTimeout(30000);

describe("TypeScript LangGraph ClickUp Brain (`lib/ai/brain/`) — Core Integration", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;

    if (originalModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalModel;
  });

  it("resolves gemini-flash-3.5 alias -> gemini-3.5-flash-lite and returns clean workspace summary without [1] brackets", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;

    const res = await runBrainSync({
      message: "Summarize my active workspace tasks",
      model: "gemini-flash-3.5",
      mode: "chat",
      history: [{ role: "user", content: "Hello Brain" }],
      workspaceContext: [
        { type: "task", id: "t-1", title: "Ship Brain AI upgrade", meta: "In Progress · High Priority" },
        { type: "doc", id: "d-1", title: "Q4 Architecture Spec", meta: "Doc" },
      ],
    });

    expect(res.ok).toBe(true);
    expect(res.connected).toBe(false);
    expect(res.model).toBe("gemini-3.5-flash-lite");
    expect(res.apiModel).toBe("gemini-3.5-flash-lite");
    expect(res.reply).toContain("Ship Brain AI upgrade");
    expect(res.reply).toContain("Q4 Architecture Spec");
    expect(res.reply).not.toContain("[1]");
    expect(res.agentUsed).toBe("Brain Assistant");
  });

  it("supports Lite GEMINI_MODEL env override cleanly", async () => {
    delete process.env.GEMINI_API_KEY;
    process.env.GEMINI_MODEL = "gemini-2.5-flash-lite";

    const res = await runBrainSync({
      message: "Hello!",
      model: "gemini-flash-3.5",
    });

    expect(res.ok).toBe(true);
    expect(res.model).toBe("gemini-2.5-flash-lite");
    expect(res.apiModel).toBe("gemini-2.5-flash-lite");
  });

  it("applies Smart Scope Guardrail: redirects unrelated topics with varied replies while allowing ClickUp-contextualized questions", async () => {
    delete process.env.GEMINI_API_KEY;

    const [sapOffTopic, physicsOffTopic, sapInClickUp] = await Promise.all([
      runBrainSync({
        message: "Tell something about SAP",
        model: "gemini-3.5-flash-lite",
      }),
      runBrainSync({
        message: "Explain quantum physics",
        model: "gemini-3.5-flash-lite",
      }),
      runBrainSync({
        message: "How can I manage an SAP implementation project in ClickUp?",
        model: "gemini-3.5-flash-lite",
      }),
    ]);

    expect(sapOffTopic.guardReason).toBe("out_of_scope_redirect");
    expect(physicsOffTopic.guardReason).toBe("out_of_scope_redirect");
    expect(sapOffTopic.reply).not.toEqual(physicsOffTopic.reply);
    expect(sapOffTopic.reply.toLowerCase()).toContain("clickup");
    expect(physicsOffTopic.reply.toLowerCase()).toContain("clickup");
    // Cross-domain ClickUp question stays 100% IN-SCOPE
    expect(sapInClickUp.guardReason || "").toBe("");
  });

  it("recalls Short-Term conversation history across turns", async () => {
    delete process.env.GEMINI_API_KEY;

    const res = await runBrainSync({
      message: "What project are we launching and when?",
      model: "gemini-flash-3.5",
      history: [
        { role: "user", content: "We are launching Project Apollo on December 20" },
        { role: "assistant", content: "Noted Project Apollo on December 20." },
      ],
    });

    expect(res.ok).toBe(true);
    expect(res.reply).toContain("Project Apollo");
    expect(res.reply).toContain("December 20");
  });

  it("enforces Employee RBAC restriction on workspace automation creation", async () => {
    delete process.env.GEMINI_API_KEY;

    const res = await runBrainSync({
      message: "Create a workspace automation when status changes to In Progress",
      model: "gemini-flash-3.5",
      workspaceMeta: {
        workspaceId: "ws-test",
        userRole: "EMPLOYEE",
      },
    });

    expect(res.ok).toBe(true);
    expect(res.agentUsed).toBe("Workspace Agent");
    expect(res.actionCards).toHaveLength(0);
    expect(res.reply.toLowerCase()).toContain("owner");
    expect(res.reply.toLowerCase()).toContain("admin");
  });

  it("supports summarize, writer, fields, and skill modes cleanly", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;

    const [modeResults, skillRes] = await Promise.all([
      Promise.all(
        (["summarize", "writer", "fields"] as const).map((mode) =>
          runBrainSync({
            message: "Release readiness summary for Sprint 12",
            model: "gemini-flash-3.5",
            mode,
          })
        )
      ),
      runBrainSync({
        message: "Create a concise daily standup digest for Acme HQ",
        model: "gemini-flash-3.5",
        mode: "skill",
        skillTitle: "Daily Standup Digest",
        workspaceContext: [
          { type: "task", id: "t-1", title: "Launch Q4 Roadmap", meta: "In Progress · High Priority" },
        ],
      }),
    ]);

    for (const res of modeResults) {
      expect(res.ok).toBe(true);
      expect(res.model).toBe("gemini-3.5-flash-lite");
      expect(res.apiModel).toBe("gemini-3.5-flash-lite");
      expect(res.reply.length).toBeGreaterThan(20);
    }
    expect(skillRes.ok).toBe(true);
    expect(skillRes.reply).toContain("Daily Standup Digest");
    expect(skillRes.reply).toContain("Launch Q4 Roadmap");
    expect(skillRes.reply).not.toContain("[1]");
    expect(skillRes.reply).not.toContain("in_progress");
  });

  it("streams status, tokens, and done events cleanly via runBrainStream", async () => {
    delete process.env.GEMINI_API_KEY;
    const events: string[] = [];
    let fullText = "";
    for await (const ev of runBrainStream({
      message: "Hello ClickUp Brain!",
      model: "gemini-3.5-flash-lite",
    })) {
      events.push(ev.type);
      if (ev.type === "token") fullText += ev.text;
    }
    expect(events).toContain("status");
    expect(events).toContain("token");
    expect(events[events.length - 1]).toBe("done");
    expect(fullText.length).toBeGreaterThan(15);
  });
});
