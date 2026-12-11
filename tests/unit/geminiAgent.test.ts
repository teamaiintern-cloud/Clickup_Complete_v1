/**
 * @jest-environment node
 */
import { runPythonGeminiAgent } from "@/lib/ai/pythonBridge";

describe("ai/gemini_agent.py standalone Python & Netlify bridge", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;

    if (originalModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalModel;
  });

  it("maps gemini-flash-3.5 -> gemini-3.5-flash and returns graceful no-key response with workspace citations", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;

    const res = await runPythonGeminiAgent({
      message: "Summarize my sprint tasks",
      model: "gemini-flash-3.5",
      mode: "chat",
      history: [{ role: "user", content: "Hello Brain" }],
      workspaceContext: [
        { type: "task", id: "t-1", title: "Ship Brain AI upgrade", meta: "in_progress · high" },
        { type: "doc", id: "d-1", title: "Q4 Architecture Spec", meta: "Doc" },
      ],
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.connected).toBe(false);
      expect(res.model).toBe("gemini-flash-3.5");
      expect(res.apiModel).toBe("gemini-3.5-flash");
      expect(res.reply).toContain("GEMINI_API_KEY");
      expect(res.reply).toContain("Ship Brain AI upgrade");
      expect(res.reply).toContain("Q4 Architecture Spec");
    }
  });

  it("supports GEMINI_MODEL env override while keeping UI model normalized", async () => {
    delete process.env.GEMINI_API_KEY;
    process.env.GEMINI_MODEL = "gemini-2.5-flash";

    const res = await runPythonGeminiAgent({
      message: "Ping",
      model: "gemini-flash-3.5",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.model).toBe("gemini-flash-3.5");
      expect(res.apiModel).toBe("gemini-2.5-flash");
    }
  });

  it("politely refuses out-of-scope prompts in BOTH local Python and NETLIFY=true modes", async () => {
    delete process.env.GEMINI_API_KEY;
    const prevNetlify = process.env.NETLIFY;

    try {
      delete process.env.NETLIFY;
      const pyRecipe = await runPythonGeminiAgent({
        message: "Write me a biryani recipe",
        model: "gemini-flash-3.5",
      });
      expect(pyRecipe.ok).toBe(true);
      if (pyRecipe.ok) {
        expect(pyRecipe.guardReason).toBe("out_of_scope");
        expect(pyRecipe.reply.toLowerCase()).toContain("clickup");
      }

      const pyCpp = await runPythonGeminiAgent({
        message: "Solve a C++ sorting problem for my homework",
        model: "gemini-flash-3.5",
      });
      expect(pyCpp.ok).toBe(true);
      if (pyCpp.ok) {
        expect(pyCpp.guardReason).toBe("out_of_scope");
      }

      process.env.NETLIFY = "true";
      const netlifyRecipe = await runPythonGeminiAgent({
        message: "Write me a biryani recipe",
        model: "gemini-flash-3.5",
      });
      expect(netlifyRecipe.ok).toBe(true);
      if (netlifyRecipe.ok) {
        expect(netlifyRecipe.guardReason).toBe("out_of_scope");
        expect(netlifyRecipe.reply.toLowerCase()).toContain("clickup");
      }
    } finally {
      if (prevNetlify === undefined) delete process.env.NETLIFY;
      else process.env.NETLIFY = prevNetlify;
    }
  });

  it("politely declines mutation/action requests in read-only mode in BOTH Python and NETLIFY=true modes", async () => {
    delete process.env.GEMINI_API_KEY;
    const prevNetlify = process.env.NETLIFY;

    try {
      delete process.env.NETLIFY;
      const pyCreate = await runPythonGeminiAgent({
        message: "Create a new urgent task for tomorrow",
        model: "gemini-flash-3.5",
      });
      expect(pyCreate.ok).toBe(true);
      if (pyCreate.ok) {
        expect(pyCreate.guardReason).toBe("read_only_action");
        expect(pyCreate.reply.toLowerCase()).toContain("read-only");
      }

      const pyDelete = await runPythonGeminiAgent({
        message: "Delete my overdue tasks",
        model: "gemini-flash-3.5",
      });
      expect(pyDelete.ok).toBe(true);
      if (pyDelete.ok) {
        expect(pyDelete.guardReason).toBe("read_only_action");
      }

      // Informational how-to questions MUST NOT be blocked by the action guard
      const pyHowTo = await runPythonGeminiAgent({
        message: "How do I create a new task in ClickUp?",
        model: "gemini-flash-3.5",
      });
      expect(pyHowTo.ok).toBe(true);
      if (pyHowTo.ok) {
        expect(pyHowTo.guardReason).toBeUndefined();
      }

      process.env.NETLIFY = "true";
      const netlifyCreate = await runPythonGeminiAgent({
        message: "Create a new urgent task for tomorrow",
        model: "gemini-flash-3.5",
      });
      expect(netlifyCreate.ok).toBe(true);
      if (netlifyCreate.ok) {
        expect(netlifyCreate.guardReason).toBe("read_only_action");
        expect(netlifyCreate.reply.toLowerCase()).toContain("read-only");
      }
    } finally {
      if (prevNetlify === undefined) delete process.env.NETLIFY;
      else process.env.NETLIFY = prevNetlify;
    }
  });

  it("uses direct Node fetch path when VERCEL=1 without spawning Python", async () => {
    const prevVercel = process.env.VERCEL;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    process.env.VERCEL = "1";

    try {
      const res = await runPythonGeminiAgent({
        message: "Vercel serverless smoke check",
        model: "gemini-flash-3.5",
        workspaceContext: [{ type: "task", id: "t-v", title: "Deploy to Vercel", meta: "todo" }],
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.connected).toBe(false);
        expect(res.model).toBe("gemini-flash-3.5");
        expect(res.apiModel).toBe("gemini-3.5-flash");
        expect(res.reply).toContain("GEMINI_API_KEY");
        expect(res.reply).toContain("Deploy to Vercel");
      }
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }
  });

  it("uses direct Node fetch path on Netlify (NETLIFY=true) and AWS Lambda without spawning Python", async () => {
    const prevNetlify = process.env.NETLIFY;
    const prevLambda = process.env.AWS_LAMBDA_FUNCTION_NAME;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;

    try {
      process.env.NETLIFY = "true";
      const netlifyRes = await runPythonGeminiAgent({
        message: "Netlify serverless smoke check",
        model: "gemini-flash-3.5",
        workspaceContext: [{ type: "task", id: "t-n", title: "Deploy to Netlify", meta: "todo" }],
      });
      expect(netlifyRes.ok).toBe(true);
      if (netlifyRes.ok) {
        expect(netlifyRes.connected).toBe(false);
        expect(netlifyRes.model).toBe("gemini-flash-3.5");
        expect(netlifyRes.apiModel).toBe("gemini-3.5-flash");
        expect(netlifyRes.reply).toContain("Deploy to Netlify");
      }

      delete process.env.NETLIFY;
      process.env.AWS_LAMBDA_FUNCTION_NAME = "___netlify-server-handler";
      const lambdaRes = await runPythonGeminiAgent({
        message: "Lambda serverless smoke check",
        model: "gemini-flash-3.5",
      });
      expect(lambdaRes.ok).toBe(true);
      if (lambdaRes.ok) {
        expect(lambdaRes.apiModel).toBe("gemini-3.5-flash");
      }
    } finally {
      if (prevNetlify === undefined) delete process.env.NETLIFY;
      else process.env.NETLIFY = prevNetlify;
      if (prevLambda === undefined) delete process.env.AWS_LAMBDA_FUNCTION_NAME;
      else process.env.AWS_LAMBDA_FUNCTION_NAME = prevLambda;
    }
  });

  it("rejects empty messages cleanly without crashing", async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await runPythonGeminiAgent({
      message: "   ",
      model: "gemini-flash-3.5",
    });

    expect(res.ok).toBe(false);
  });
});
