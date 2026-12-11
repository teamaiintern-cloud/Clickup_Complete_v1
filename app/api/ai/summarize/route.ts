import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runAiCompletion } from "@/lib/ai/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Sign in before asking for a summary." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    taskId?: string;
    title?: string;
    content?: string;
    provider?: string;
  };
  const taskId = (body.taskId ?? "").trim();
  const rawTitle = (body.title ?? "").trim();
  const rawContent = (body.content ?? "").trim();

  // Support freeform SyncUp / meeting / doc summaries alongside taskId summaries
  if (!taskId && (rawTitle || rawContent)) {
    const promptInput = `${rawTitle}\n${rawContent.slice(0, 5000)}`.trim();
    const result = await runAiCompletion(
      "Summarize the ClickUp meeting or document notes in two concise sentences highlighting key decisions and next steps.",
      promptInput,
      body.provider,
      { mode: "summarize" }
    );
    if (!result.ok) {
      return NextResponse.json({
        summary: `Summary for ${rawTitle || "Notes"}: ${rawContent ? rawContent.slice(0, 220) : "Key discussion points captured."}`,
        sample: true,
      });
    }
    return NextResponse.json({
      summary: result.text,
      provider: result.provider,
      model: result.model,
      sample: !result.connected,
    });
  }

  if (!taskId || !UUID_RE.test(taskId)) {
    return NextResponse.json({ error: "Choose a valid task." }, { status: 400 });
  }

  const { data: task, error } = await supabase
    .from("tasks")
    .select("id, task_name, details, status")
    .eq("id", taskId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Could not read task." }, { status: 400 });
  }
  if (!task) {
    return NextResponse.json({ error: "That task is not available." }, { status: 404 });
  }

  const result = await runAiCompletion(
    "Summarize the task in two short sentences.",
    `${task.task_name}\n${String(task.details ?? "").slice(0, 5000)}`,
    body.provider,
    { mode: "summarize" }
  );

  if (!result.ok) {
    if (!result.connected) {
      const name = String(task.task_name ?? "Task");
      return NextResponse.json({
        summary: `sample, no API key. ${name} is ${String(task.status ?? "open")}.`,
        sample: true,
      });
    }
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  return NextResponse.json({
    summary: result.text,
    provider: result.provider,
    model: result.model,
    sample: !result.connected,
  });
}
