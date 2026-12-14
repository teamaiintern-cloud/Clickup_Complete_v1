/**
 * Direct In-Process ClickUp Workspace Productivity Tools (`lib/ai/brain/tools/workspaceTools.ts`)
 * ===============================================================================================
 *
 * Handles Docs, Meetings (with live invitee notifications!), Goals, Automations
 * (strictly Owner/Admin only via `lib/permissions/rbac.ts`), and Long-Term Memories
 * directly through the caller's authenticated Supabase client.
 */

import { hasWorkspacePermission, restrictedTooltip } from "@/lib/permissions/rbac";
import { UUID_RE } from "@/lib/ai/toolAuth";
import { parseNaturalDateIso } from "../dateParser";
import { saveLongTermMemoryRow } from "../memory";
import type { BrainExecutionContext, LongTermMemoryItem } from "../types";

export async function createDocTool(
  ctx: BrainExecutionContext,
  input: { title: string; content: string }
): Promise<{ ok: boolean; error?: string; doc?: { id: string; title: string; href: string } }> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  if (!hasWorkspacePermission(ctx.role, "docs_whiteboards.collaborate")) {
    return { ok: false, error: "Permission denied." };
  }
  const title = (input.title || "Untitled Doc").trim().slice(0, 180);
  const { data: doc, error } = await ctx.supabase
    .from("docs")
    .insert({ workspace_id: ctx.workspaceId, created_by: ctx.userId, title, visibility: "public" })
    .select("id, title")
    .single();
  if (error || !doc) return { ok: false, error: error?.message || "Could not create Doc." };

  const docId = String(doc.id);
  const paragraphs = input.content.trim()
    ? input.content.trim().split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    : [title];
  const htmlBody = paragraphs
    .map((p) => `<p>${p.replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br/>")}</p>`)
    .join("");
  await ctx.supabase.from("doc_pages").insert({
    doc_id: docId,
    title,
    content_html: htmlBody,
    content_text: input.content.trim() || title,
    position: 0,
  });
  return { ok: true, doc: { id: docId, title: String(doc.title), href: `/${ctx.workspaceId}/docs/${docId}` } };
}

export async function updateDocTool(
  ctx: BrainExecutionContext,
  input: { docId?: string | null; newTitle?: string | null; content?: string | null }
): Promise<{ ok: boolean; error?: string; doc?: { id: string; title: string; href: string } }> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  let targetDocId = input.docId && UUID_RE.test(input.docId) ? input.docId : "";
  let currentTitle = "";

  if (targetDocId) {
    const { data } = await ctx.supabase
      .from("docs")
      .select("id, title")
      .eq("id", targetDocId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (data) currentTitle = String(data.title);
    else targetDocId = "";
  }
  if (!targetDocId) {
    const { data: latest } = await ctx.supabase
      .from("docs")
      .select("id, title")
      .eq("workspace_id", ctx.workspaceId)
      .order("updated_at", { ascending: false })
      .limit(1);
    if (latest?.[0]) {
      targetDocId = String(latest[0].id);
      currentTitle = String(latest[0].title);
    }
  }
  if (!targetDocId) return { ok: false, error: "Doc not found." };

  const nextTitle = (input.newTitle || "").trim().slice(0, 180) || currentTitle;
  if (nextTitle !== currentTitle) {
    await ctx.supabase.from("docs").update({ title: nextTitle }).eq("id", targetDocId);
  }
  if (input.content && input.content.trim()) {
    const { data: pages } = await ctx.supabase
      .from("doc_pages")
      .select("id, content_text, content_html")
      .eq("doc_id", targetDocId)
      .order("position", { ascending: true })
      .limit(1);
    if (pages?.[0]) {
      const appended = input.content.trim();
      const escaped = appended.replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br/>");
      await ctx.supabase
        .from("doc_pages")
        .update({
          content_text: `${String(pages[0].content_text ?? "")}\n\n${appended}`.trim(),
          content_html: `${String(pages[0].content_html ?? "")}<p>${escaped}</p>`,
        })
        .eq("id", pages[0].id);
    }
  }
  return { ok: true, doc: { id: targetDocId, title: nextTitle, href: `/${ctx.workspaceId}/docs/${targetDocId}` } };
}

export async function scheduleMeetingTool(
  ctx: BrainExecutionContext,
  input: { title: string; startsAtText?: string; durationMinutes?: number; agenda?: string; invitees?: string[] }
): Promise<{
  ok: boolean;
  error?: string;
  meeting?: { id: string; title: string; startsAt: string; durationMinutes: number; invitees: string[]; href: string };
}> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  const title = (input.title || "Team Sync").trim().slice(0, 180);
  const parsedDate = parseNaturalDateIso(input.startsAtText);
  const startsAt = parsedDate || new Date(Date.now() + 3600_000).toISOString();
  const durationMinutes = Math.max(15, Math.min(240, Math.round(input.durationMinutes ?? 30)));
  const agenda = String(input.agenda ?? "").slice(0, 2000);

  const { data: channel } = await ctx.supabase
    .from("chat_channels")
    .insert({
      workspace_id: ctx.workspaceId,
      created_by: ctx.userId,
      name: title.slice(0, 100),
      kind: "public",
      visibility: "public",
      topic: "Meeting chat",
    })
    .select("id")
    .maybeSingle();

  const { data: meeting, error } = await ctx.supabase
    .from("meetings")
    .insert({
      workspace_id: ctx.workspaceId,
      channel_id: channel?.id ?? null,
      created_by: ctx.userId,
      host_id: ctx.userId,
      title,
      starts_at: startsAt,
      duration_minutes: durationMinutes,
      agenda,
    })
    .select("id, title, starts_at, duration_minutes")
    .single();
  if (error || !meeting) return { ok: false, error: error?.message || "Could not schedule meeting." };

  const meetingId = String(meeting.id);
  const { data: profiles } = await ctx.supabase.rpc("list_workspace_profiles", {
    p_workspace_id: ctx.workspaceId,
  });
  const profileRows = Array.isArray(profiles) ? (profiles as Array<Record<string, unknown>>) : [];
  const inviteeIds = new Set<string>([ctx.userId]);
  const inviteeNames: string[] = [];

  for (const raw of input.invitees ?? []) {
    const needle = raw.trim().toLowerCase();
    if (!needle) continue;
    const hit = profileRows.find(
      (p) =>
        String(p.id) === raw ||
        String(p.full_name ?? "").toLowerCase().includes(needle) ||
        String(p.email ?? "").toLowerCase().includes(needle)
    );
    if (hit) {
      inviteeIds.add(String(hit.id));
      inviteeNames.push(String(hit.full_name || hit.email || "Member"));
    }
  }

  await ctx.supabase.from("meeting_invitees").upsert(
    Array.from(inviteeIds).map((uid) => ({
      meeting_id: meetingId,
      user_id: uid,
      rsvp_status: uid === ctx.userId ? "going" : "pending",
    })),
    { onConflict: "meeting_id,user_id", ignoreDuplicates: true }
  );

  await Promise.all(
    Array.from(inviteeIds)
      .filter((uid) => uid !== ctx.userId)
      .map((uid) =>
        ctx.supabase!.rpc("notify_workspace_member", {
          p_workspace_id: ctx.workspaceId,
          p_recipient_id: uid,
          p_kind: "meeting_invite",
          p_title: `Meeting invite: ${title}`,
          p_body: agenda || "Scheduled via ClickUp Brain.",
          p_href: `/${ctx.workspaceId}/syncup/${meetingId}`,
          p_metadata: { meeting_id: meetingId },
        })
      )
  );

  return {
    ok: true,
    meeting: {
      id: meetingId,
      title: String(meeting.title),
      startsAt: String(meeting.starts_at),
      durationMinutes: Number(meeting.duration_minutes ?? 30),
      invitees: inviteeNames,
      href: `/${ctx.workspaceId}/syncup/${meetingId}`,
    },
  };
}

export async function createGoalTool(
  ctx: BrainExecutionContext,
  input: { title: string; description?: string; targetName?: string; targetValue?: number }
): Promise<{ ok: boolean; error?: string; goal?: { id: string; title: string; href: string } }> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  const name = (input.title || "Workspace Goal").trim().slice(0, 160);
  const { data: goal, error } = await ctx.supabase
    .from("goals")
    .insert({
      workspace_id: ctx.workspaceId,
      created_by: ctx.userId,
      owner_id: ctx.userId,
      name,
      description: String(input.description ?? "").slice(0, 2000),
    })
    .select("id, name")
    .single();
  if (error || !goal) return { ok: false, error: error?.message || "Could not create Goal." };

  if (input.targetName?.trim()) {
    await ctx.supabase.from("goal_targets").insert({
      goal_id: goal.id,
      name: input.targetName.trim().slice(0, 160),
      kind: "number",
      target_value: input.targetValue && input.targetValue > 0 ? input.targetValue : 100,
      current_value: 0,
    });
  }
  return { ok: true, goal: { id: String(goal.id), title: String(goal.name), href: `/${ctx.workspaceId}/goals` } };
}

export async function createAutomationTool(
  ctx: BrainExecutionContext,
  input: {
    title: string;
    triggerKind: string;
    conditions: Record<string, unknown>;
    actions: Array<Record<string, unknown>>;
  }
): Promise<{
  ok: boolean;
  code?: string;
  status?: number;
  error?: string;
  automation?: { id: string; title: string; triggerKind: string; href: string };
}> {
  if (!hasWorkspacePermission(ctx.role, "automations.manage")) {
    return {
      ok: false,
      code: "FORBIDDEN_RBAC",
      status: 403,
      error: restrictedTooltip("automations.manage"),
    };
  }
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };

  const { data, error } = await ctx.supabase
    .from("automations")
    .insert({
      workspace_id: ctx.workspaceId,
      created_by: ctx.userId,
      name: (input.title || "AI Workflow Automation").trim().slice(0, 150),
      enabled: true,
      trigger_kind: input.triggerKind || "status_changed",
      scope_type: "workspace",
      conditions: input.conditions,
      actions: input.actions,
    })
    .select("id, name, trigger_kind")
    .single();
  if (error || !data) return { ok: false, error: error?.message || "Could not create automation." };
  return {
    ok: true,
    automation: {
      id: String(data.id),
      title: String(data.name),
      triggerKind: String(data.trigger_kind),
      href: `/${ctx.workspaceId}/automations`,
    },
  };
}

export async function manageMemoryTool(
  ctx: BrainExecutionContext,
  input: { action: "save" | "list" | "delete"; fact?: LongTermMemoryItem; memoryId?: string }
): Promise<{ ok: boolean; memory?: LongTermMemoryItem; memories?: LongTermMemoryItem[]; error?: string }> {
  if (input.action === "save" && input.fact) {
    return saveLongTermMemoryRow({
      supabase: ctx.supabase,
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      fact: input.fact,
    });
  }
  if (!ctx.supabase) return { ok: true, memories: [] };
  if (input.action === "list") {
    const { data, error } = await ctx.supabase
      .from("ai_long_term_memories")
      .select("id, scope, category, content, importance, updated_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("importance", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(30);
    if (error) return { ok: false, error: error.message };
    return { ok: true, memories: (data ?? []) as LongTermMemoryItem[] };
  }
  if (input.action === "delete" && input.memoryId && UUID_RE.test(input.memoryId)) {
    const { error } = await ctx.supabase
      .from("ai_long_term_memories")
      .delete()
      .eq("id", input.memoryId)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }
  return { ok: false, error: "Invalid memory operation." };
}
