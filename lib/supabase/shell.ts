import { createClient } from "./client";
import { requireCurrentUserId } from "./auth";
import { DEFAULT_NAV, normalizeNav, type NavLayout } from "@/lib/shell/nav";

function assertOk(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

export async function loadNavLayout(workspaceId: string): Promise<NavLayout> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("user_workspace_settings")
    .select("nav_layout")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  assertOk(error, "Could not load navigation.");
  return data?.nav_layout ? normalizeNav(data.nav_layout) : DEFAULT_NAV;
}

export async function saveNavLayout(workspaceId: string, layout: NavLayout): Promise<NavLayout> {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("user_workspace_settings").upsert(
    { workspace_id: workspaceId, user_id: userId, nav_layout: layout },
    { onConflict: "workspace_id,user_id" }
  );
  assertOk(error, "Could not save navigation.");
  return layout;
}

export async function listConnections(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("app_connections")
    .select("id, app_key, app_name, category")
    .eq("workspace_id", workspaceId);
  assertOk(error, "Could not load connections.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    key: String(row.app_key),
    name: String(row.app_name),
    category: String(row.category),
  }));
}

export async function connectApp(workspaceId: string, appKey: string, appName: string, category: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("app_connections").upsert(
    {
      workspace_id: workspaceId,
      user_id: userId,
      app_key: appKey,
      app_name: appName,
      category,
    },
    { onConflict: "workspace_id,app_key" }
  );
  assertOk(error, "Could not save the connection.");
}

export async function disconnectApp(workspaceId: string, appKey: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("app_connections")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("app_key", appKey);
  assertOk(error, "Could not disconnect the app.");
}

export async function listMcps(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("custom_mcps")
    .select("id, name, url")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load custom MCP servers.");
  return (data ?? []).map((row) => ({ id: String(row.id), name: String(row.name), url: String(row.url) }));
}

export async function addMcp(workspaceId: string, name: string, url: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("custom_mcps").insert({
    workspace_id: workspaceId,
    user_id: userId,
    name: name.trim(),
    url: url.trim(),
  });
  assertOk(error, "Could not save the MCP server.");
}

export async function listPosts(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("posts")
    .select("id, author_id, body, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load posts.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    authorId: String(row.author_id),
    body: String(row.body),
    createdAt: String(row.created_at),
  }));
}

export async function createPost(workspaceId: string, body: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("posts").insert({
    workspace_id: workspaceId,
    author_id: userId,
    body: body.trim(),
  });
  assertOk(error, "Could not publish the post.");
}

export async function updatePost(postId: string, body: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("posts")
    .update({ body: body.trim() })
    .eq("id", postId);
  assertOk(error, "Could not update the post.");
}

export async function deletePost(postId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("posts").delete().eq("id", postId);
  assertOk(error, "Could not delete the post.");
}

export type SkillRecord = {
  id: string;
  title: string;
  prompt: string;
  description: string;
  category: string;
  icon: string;
  accentColor: string;
  triggerCommand: string;
  outputFormat: string;
  isActive: boolean;
  usageCount: number;
  lastRunAt: string | null;
  createdAt: string;
};

export async function listSkills(workspaceId: string): Promise<SkillRecord[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("skills")
    .select(
      "id, title, prompt, description, category, icon, accent_color, trigger_command, output_format, is_active, usage_count, last_run_at, created_at"
    )
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load skills.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    title: String(row.title),
    prompt: String(row.prompt),
    description: String(row.description ?? ""),
    category: String(row.category ?? "Custom Skills"),
    icon: String(row.icon ?? "sparkles"),
    accentColor: String(row.accent_color ?? "#7b68ee"),
    triggerCommand: String(row.trigger_command ?? ""),
    outputFormat: String(row.output_format ?? "markdown"),
    isActive: row.is_active !== false,
    usageCount: Number(row.usage_count ?? 0),
    lastRunAt: row.last_run_at ? String(row.last_run_at) : null,
    createdAt: String(row.created_at ?? ""),
  }));
}

export async function createSkill(
  workspaceId: string,
  title: string,
  prompt: string,
  meta?: {
    description?: string;
    category?: string;
    icon?: string;
    accentColor?: string;
    triggerCommand?: string;
    outputFormat?: string;
    isActive?: boolean;
  }
) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("skills").insert({
    workspace_id: workspaceId,
    user_id: userId,
    title: title.trim(),
    prompt: prompt.trim(),
    description: (meta?.description ?? "").trim(),
    category: (meta?.category ?? "Custom Skills").trim() || "Custom Skills",
    icon: (meta?.icon ?? "sparkles").trim() || "sparkles",
    accent_color: (meta?.accentColor ?? "#7b68ee").trim() || "#7b68ee",
    trigger_command: (meta?.triggerCommand ?? "").trim(),
    output_format: (meta?.outputFormat ?? "markdown").trim() || "markdown",
    is_active: meta?.isActive ?? true,
  });
  assertOk(error, "Could not save the skill.");
}

export async function updateSkill(
  skillId: string,
  title: string,
  prompt: string,
  meta?: {
    description?: string;
    category?: string;
    icon?: string;
    accentColor?: string;
    triggerCommand?: string;
    outputFormat?: string;
    isActive?: boolean;
  }
) {
  const supabase = createClient();
  const body: Record<string, unknown> = {
    title: title.trim(),
    prompt: prompt.trim(),
  };
  if (meta?.description !== undefined) body.description = meta.description.trim();
  if (meta?.category !== undefined) body.category = meta.category.trim();
  if (meta?.icon !== undefined) body.icon = meta.icon.trim();
  if (meta?.accentColor !== undefined) body.accent_color = meta.accentColor.trim();
  if (meta?.triggerCommand !== undefined) body.trigger_command = meta.triggerCommand.trim();
  if (meta?.outputFormat !== undefined) body.output_format = meta.outputFormat.trim();
  if (meta?.isActive !== undefined) body.is_active = meta.isActive;
  const { error } = await supabase.from("skills").update(body).eq("id", skillId);
  assertOk(error, "Could not update the skill.");
}

export async function toggleSkillActive(skillId: string, isActive: boolean) {
  const supabase = createClient();
  const { error } = await supabase.from("skills").update({ is_active: isActive }).eq("id", skillId);
  assertOk(error, "Could not update skill status.");
}

export async function recordSkillRun(skillId: string, currentUsage: number) {
  const supabase = createClient();
  const { error } = await supabase
    .from("skills")
    .update({ usage_count: Math.max(0, currentUsage) + 1, last_run_at: new Date().toISOString() })
    .eq("id", skillId);
  assertOk(error, "Could not record skill run.");
}

export async function deleteSkill(skillId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("skills").delete().eq("id", skillId);
  assertOk(error, "Could not delete the skill.");
}

export async function listAiChats(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ai_chats")
    .select("id, title, created_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load AI chats.");
  return (data ?? []).map((row) => ({ id: String(row.id), title: String(row.title), createdAt: String(row.created_at) }));
}

export async function createAiChat(workspaceId: string, title: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ai_chats")
    .insert({ workspace_id: workspaceId, user_id: userId, title: title.slice(0, 160) || "New chat" })
    .select("id")
    .single();
  assertOk(error, "Could not start the chat.");
  return String(data?.id);
}

export async function listAiMessages(chatId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ai_messages")
    .select("id, role, body, created_at")
    .eq("chat_id", chatId)
    .order("created_at", { ascending: true });
  assertOk(error, "Could not load the chat.");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    role: String(row.role),
    body: String(row.body),
  }));
}

export async function addAiMessage(chatId: string, role: "user" | "assistant", body: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { error } = await supabase.from("ai_messages").insert({
    chat_id: chatId,
    author_id: userId,
    role,
    body,
  });
  assertOk(error, "Could not save the message.");
}

export async function listTeams(workspaceId: string) {
  const supabase = createClient();
  const { data, error } = await supabase.from("teams").select("id, name").eq("workspace_id", workspaceId).order("name");
  assertOk(error, "Could not load teams.");
  return (data ?? []).map((row) => ({ id: String(row.id), name: String(row.name) }));
}

export async function createTeam(workspaceId: string, name: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("teams")
    .insert({ workspace_id: workspaceId, created_by: userId, name: name.trim() || "Team" })
    .select("id")
    .single();
  assertOk(error, "Could not create the team.");
  return String(data?.id);
}

export async function listMyTasks(workspaceId?: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  let query = supabase
    .from("task_assignees")
    .select(
      "task_id, tasks!inner(id, task_name, status, due_date, priority, archived_at, deleted_at, lists!tasks_list_id_fkey!inner(space_id, spaces!inner(workspace_id)))"
    )
    .eq("user_id", userId)
    .is("tasks.deleted_at", null)
    .is("tasks.archived_at", null);
  if (workspaceId) {
    query = query.eq("tasks.lists.spaces.workspace_id", workspaceId);
  }
  const { data, error } = await query;
  assertOk(error, "Could not load your tasks.");
  return (data ?? []).map((row) => {
    const task = Array.isArray(row.tasks) ? row.tasks[0] : row.tasks;
    return {
      id: String(row.task_id),
      name: task ? String((task as { task_name?: string }).task_name ?? "Task") : "Task",
      status: task ? String((task as { status?: string }).status ?? "") : "",
    };
  });
}

export async function listAssignedComments(workspaceId: string) {
  const userId = await requireCurrentUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("comments")
    .select("id, task_id, body_text, resolved_at, created_at, tasks(task_name)")
    .eq("workspace_id", workspaceId)
    .eq("assignee_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  assertOk(error, "Could not load assigned comments.");
  return (data ?? []).map((row) => {
    const t = Array.isArray(row.tasks) ? row.tasks[0] : row.tasks;
    return {
      id: String(row.id),
      taskId: String(row.task_id),
      taskName: t ? String((t as { task_name?: string }).task_name ?? "Task") : "Task",
      body: String(row.body_text ?? ""),
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
      createdAt: String(row.created_at),
    };
  });
}

export async function setAssignedCommentResolved(commentId: string, resolved: boolean) {
  const supabase = createClient();
  const { error } = await supabase
    .from("comments")
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq("id", commentId);
  assertOk(error, "Could not update comment status.");
}

export type DetailedArtifactItem = {
  id: string;
  kind: "attachment" | "clip";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  createdAt: string;
  taskId: string | null;
  taskName: string | null;
  listId: string | null;
  listName: string | null;
  spaceName: string | null;
  uploaderId: string | null;
  uploaderName: string;
  signedPreviewUrl: string | null;
  downloadUrl: string;
};

export async function listWorkspaceArtifactsDetailed(
  workspaceId: string
): Promise<DetailedArtifactItem[]> {
  const supabase = createClient();
  const [filesRes, clipsRes, profilesRes, spacesRes] = await Promise.all([
    supabase
      .from("attachments")
      .select("id, file_name, mime_type, size_bytes, storage_path, task_id, uploaded_by, created_at")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(120),
    supabase
      .from("clips")
      .select("id, title, storage_path, task_id, created_by, created_at")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(80),
    supabase.rpc("list_workspace_profiles", { p_workspace_id: workspaceId }),
    supabase.from("spaces").select("id, name").eq("workspace_id", workspaceId).is("deleted_at", null),
  ]);

  assertOk(filesRes.error, "Could not load workspace files.");
  assertOk(clipsRes.error, "Could not load workspace clips.");

  const rawFiles = filesRes.data ?? [];
  const rawClips = clipsRes.data ?? [];

  const profileMap = new Map<string, string>();
  const profileRows = Array.isArray(profilesRes.data)
    ? (profilesRes.data as Array<Record<string, unknown>>)
    : [];
  for (const p of profileRows) {
    profileMap.set(String(p.id), String(p.full_name || p.email || "Workspace Member"));
  }

  const spaceNameMap = new Map((spacesRes.data ?? []).map((s) => [String(s.id), String(s.name ?? "Space")]));

  // Collect referenced task IDs so we resolve real human Task Name, List Name & Space Name (0 UUIDs!)
  const taskIds = Array.from(
    new Set(
      [
        ...rawFiles.map((f) => (f.task_id ? String(f.task_id) : "")),
        ...rawClips.map((c) => (c.task_id ? String(c.task_id) : "")),
      ].filter(Boolean)
    )
  );

  const taskMetaMap = new Map<
    string,
    { taskName: string; listId: string | null; listName: string | null; spaceName: string | null }
  >();

  if (taskIds.length > 0) {
    const { data: taskRows } = await supabase
      .from("tasks")
      .select("id, task_name, list_id")
      .in("id", taskIds);
    const listIds = Array.from(
      new Set((taskRows ?? []).map((t) => (t.list_id ? String(t.list_id) : "")).filter(Boolean))
    );
    const listMap = new Map<string, { name: string; spaceId: string | null }>();
    if (listIds.length > 0) {
      const { data: listRows } = await supabase
        .from("lists")
        .select("id, name, space_id")
        .in("id", listIds);
      for (const l of listRows ?? []) {
        listMap.set(String(l.id), {
          name: String(l.name ?? "List"),
          spaceId: l.space_id ? String(l.space_id) : null,
        });
      }
    }
    for (const t of taskRows ?? []) {
      const lid = t.list_id ? String(t.list_id) : null;
      const listInfo = lid ? listMap.get(lid) : undefined;
      taskMetaMap.set(String(t.id), {
        taskName: String(t.task_name ?? "Untitled Task"),
        listId: lid,
        listName: listInfo?.name ?? null,
        spaceName: listInfo?.spaceId ? spaceNameMap.get(listInfo.spaceId) ?? null : null,
      });
    }
  }

  // Generate fresh signed preview URLs for image attachments in one batch
  const imagePaths = rawFiles
    .filter((f) => String(f.mime_type ?? "").toLowerCase().startsWith("image/") && f.storage_path)
    .map((f) => String(f.storage_path));

  const signedPreviewByPath = new Map<string, string>();
  if (imagePaths.length > 0) {
    const { data: signed } = await supabase.storage
      .from("task-attachments")
      .createSignedUrls(imagePaths, 3600);
    for (const entry of signed ?? []) {
      if (entry.path && entry.signedUrl) {
        signedPreviewByPath.set(entry.path, entry.signedUrl);
      }
    }
  }

  const items: DetailedArtifactItem[] = [];

  for (const f of rawFiles) {
    const id = String(f.id);
    const tid = f.task_id ? String(f.task_id) : null;
    const tMeta = tid ? taskMetaMap.get(tid) : undefined;
    const uid = f.uploaded_by ? String(f.uploaded_by) : null;
    const storagePath = String(f.storage_path ?? "");
    items.push({
      id,
      kind: "attachment",
      fileName: String(f.file_name ?? "Attachment"),
      mimeType: String(f.mime_type ?? "application/octet-stream"),
      sizeBytes: Number(f.size_bytes ?? 0),
      storagePath,
      createdAt: String(f.created_at ?? ""),
      taskId: tid,
      taskName: tMeta?.taskName ?? null,
      listId: tMeta?.listId ?? null,
      listName: tMeta?.listName ?? null,
      spaceName: tMeta?.spaceName ?? null,
      uploaderId: uid,
      uploaderName: (uid && profileMap.get(uid)) || "Workspace Member",
      signedPreviewUrl: signedPreviewByPath.get(storagePath) ?? null,
      downloadUrl: `/api/artifacts/download?kind=attachment&id=${encodeURIComponent(id)}`,
    });
  }

  for (const c of rawClips) {
    const id = String(c.id);
    const tid = c.task_id ? String(c.task_id) : null;
    const tMeta = tid ? taskMetaMap.get(tid) : undefined;
    const uid = c.created_by ? String(c.created_by) : null;
    const title = String(c.title ?? "Clip Recording");
    items.push({
      id,
      kind: "clip",
      fileName: title.endsWith(".webm") ? title : `${title}.webm`,
      mimeType: "video/webm",
      sizeBytes: 0,
      storagePath: String(c.storage_path ?? ""),
      createdAt: String(c.created_at ?? ""),
      taskId: tid,
      taskName: tMeta?.taskName ?? null,
      listId: tMeta?.listId ?? null,
      listName: tMeta?.listName ?? null,
      spaceName: tMeta?.spaceName ?? null,
      uploaderId: uid,
      uploaderName: (uid && profileMap.get(uid)) || "Workspace Member",
      signedPreviewUrl: null,
      downloadUrl: `/api/artifacts/download?kind=clip&id=${encodeURIComponent(id)}`,
    });
  }

  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return items;
}

export async function listArtifacts(workspaceId: string) {
  const supabase = createClient();
  const [files, clips] = await Promise.all([
    supabase.from("attachments").select("id, file_name, task_id, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(80),
    supabase.from("clips").select("id, title, task_id, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(80),
  ]);
  assertOk(files.error, "Could not load files.");
  assertOk(clips.error, "Could not load clips.");
  return {
    files: (files.data ?? []).map((row) => ({ id: String(row.id), name: String(row.file_name), taskId: String(row.task_id) })),
    clips: (clips.data ?? []).map((row) => ({ id: String(row.id), name: String(row.title), taskId: row.task_id ? String(row.task_id) : "" })),
  };
}

export async function listTrash(workspaceId: string) {
  const supabase = createClient();
  const { data: spaces, error: spaceError } = await supabase.from("spaces").select("id").eq("workspace_id", workspaceId);
  assertOk(spaceError, "Could not load spaces.");
  const spaceIds = (spaces ?? []).map((row) => String(row.id));
  if (spaceIds.length === 0) return [];
  const { data: lists, error: listError } = await supabase.from("lists").select("id").in("space_id", spaceIds);
  assertOk(listError, "Could not load lists.");
  const listIds = (lists ?? []).map((row) => String(row.id));
  if (listIds.length === 0) return [];
  const { data, error } = await supabase
    .from("tasks")
    .select("id, task_name, deleted_at")
    .in("list_id", listIds)
    .not("deleted_at", "is", null)
    .limit(100);
  assertOk(error, "Could not load trash.");
  return (data ?? []).map((row) => ({ id: String(row.id), name: String(row.task_name) }));
}
