import { createClient } from "@/lib/supabase/client";
import { normalizeWorkspaceRole, roleDisplayLabel } from "@/lib/permissions/rbac";

export type PostCategory =
  | "Announcement"
  | "Project Update"
  | "Discussion"
  | "Idea"
  | "Release Note"
  | "Update";

export const POST_CATEGORIES: PostCategory[] = [
  "Announcement",
  "Project Update",
  "Discussion",
  "Idea",
  "Release Note",
];

export const POST_REACTION_EMOJIS = ["👍", "🎉", "❤️", "👀", "🚀"] as const;

export type PostReactionItem = {
  postId: string;
  userId: string;
  emoji: string;
};

export type PostCommentItem = {
  id: string;
  postId: string;
  workspaceId: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  body: string;
  createdAt: string;
};

export type WorkspacePostRecord = {
  id: string;
  workspaceId: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  title: string;
  body: string;
  category: PostCategory;
  isPinned: boolean;
  spaceId: string | null;
  spaceName: string | null;
  listId: string | null;
  listName: string | null;
  createdAt: string;
  updatedAt: string;
  reactions: PostReactionItem[];
  comments: PostCommentItem[];
};

function assertOk(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

async function requireUserId(): Promise<string> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Please sign in to continue.");
  return data.user.id;
}

export async function listWorkspacePosts(workspaceId: string): Promise<WorkspacePostRecord[]> {
  const supabase = createClient();
  const [postsRes, profilesRes, membersRes, spacesRes] = await Promise.all([
    supabase
      .from("posts")
      .select("id, workspace_id, author_id, title, body, category, is_pinned, space_id, list_id, created_at, updated_at")
      .eq("workspace_id", workspaceId)
      .order("is_pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.rpc("list_workspace_profiles", { p_workspace_id: workspaceId }),
    supabase.from("workspace_members").select("user_id, role").eq("workspace_id", workspaceId),
    supabase.from("spaces").select("id, name").eq("workspace_id", workspaceId).is("deleted_at", null),
  ]);

  assertOk(postsRes.error, "Could not load workspace posts.");

  const rawPosts = postsRes.data ?? [];
  const postIds = rawPosts.map((p) => String(p.id));
  const spaceIds = (spacesRes.data ?? []).map((s) => String(s.id));

  const [reactionsRes, commentsRes, listsRes] = await Promise.all([
    postIds.length > 0
      ? supabase.from("post_reactions").select("post_id, user_id, emoji").in("post_id", postIds)
      : Promise.resolve({ data: [], error: null }),
    postIds.length > 0
      ? supabase
          .from("post_comments")
          .select("id, post_id, workspace_id, author_id, body, created_at")
          .in("post_id", postIds)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    spaceIds.length > 0
      ? supabase.from("lists").select("id, name, space_id").in("space_id", spaceIds).is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const profileMap = new Map<string, string>();
  const profileRows = Array.isArray(profilesRes.data)
    ? (profilesRes.data as Array<Record<string, unknown>>)
    : [];
  for (const p of profileRows) {
    profileMap.set(String(p.id), String(p.full_name || p.email || "Workspace Member"));
  }

  const roleMap = new Map<string, string>();
  for (const m of membersRes.data ?? []) {
    roleMap.set(String(m.user_id), roleDisplayLabel(normalizeWorkspaceRole(String(m.role ?? "MEMBER"))));
  }

  const spaceNameMap = new Map((spacesRes.data ?? []).map((s) => [String(s.id), String(s.name ?? "Space")]));
  const listNameMap = new Map((listsRes.data ?? []).map((l) => [String(l.id), String(l.name ?? "List")]));

  const reactionsByPost = new Map<string, PostReactionItem[]>();
  for (const r of reactionsRes.data ?? []) {
    const pid = String(r.post_id);
    const list = reactionsByPost.get(pid) ?? [];
    list.push({ postId: pid, userId: String(r.user_id), emoji: String(r.emoji) });
    reactionsByPost.set(pid, list);
  }

  const commentsByPost = new Map<string, PostCommentItem[]>();
  for (const c of commentsRes.data ?? []) {
    const pid = String(c.post_id);
    const aid = String(c.author_id);
    const list = commentsByPost.get(pid) ?? [];
    list.push({
      id: String(c.id),
      postId: pid,
      workspaceId: String(c.workspace_id),
      authorId: aid,
      authorName: profileMap.get(aid) ?? "Workspace Member",
      authorRole: roleMap.get(aid) ?? "Employee",
      body: String(c.body ?? ""),
      createdAt: String(c.created_at ?? ""),
    });
    commentsByPost.set(pid, list);
  }

  return rawPosts.map((row) => {
    const id = String(row.id);
    const aid = String(row.author_id);
    const sid = row.space_id ? String(row.space_id) : null;
    const lid = row.list_id ? String(row.list_id) : null;
    const rawBody = String(row.body ?? "");
    const rawTitle = String(row.title ?? "").trim();
    const derivedTitle =
      rawTitle ||
      rawBody
        .split(/\r?\n/)[0]
        .replace(/^#+\s*/, "")
        .slice(0, 80) ||
      "Team Update";

    return {
      id,
      workspaceId: String(row.workspace_id),
      authorId: aid,
      authorName: profileMap.get(aid) ?? "Workspace Member",
      authorRole: roleMap.get(aid) ?? "Employee",
      title: derivedTitle,
      body: rawBody,
      category: (String(row.category || "Update") as PostCategory),
      isPinned: Boolean(row.is_pinned),
      spaceId: sid,
      spaceName: sid ? spaceNameMap.get(sid) ?? null : null,
      listId: lid,
      listName: lid ? listNameMap.get(lid) ?? null : null,
      createdAt: String(row.created_at ?? ""),
      updatedAt: String(row.updated_at ?? row.created_at ?? ""),
      reactions: reactionsByPost.get(id) ?? [],
      comments: commentsByPost.get(id) ?? [],
    };
  });
}

export async function createWorkspacePost(input: {
  workspaceId: string;
  title: string;
  body: string;
  category: PostCategory;
  isPinned?: boolean;
  spaceId?: string | null;
  listId?: string | null;
}) {
  const userId = await requireUserId();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("posts")
    .insert({
      workspace_id: input.workspaceId,
      author_id: userId,
      title: input.title.trim().slice(0, 180),
      body: input.body.trim(),
      category: input.category,
      is_pinned: Boolean(input.isPinned),
      space_id: input.spaceId || null,
      list_id: input.listId || null,
    })
    .select("id")
    .single();
  assertOk(error, "Could not publish post.");
  return String(data?.id ?? "");
}

export async function updateWorkspacePost(
  postId: string,
  patch: Partial<{
    title: string;
    body: string;
    category: PostCategory;
    isPinned: boolean;
    spaceId: string | null;
    listId: string | null;
  }>
) {
  const supabase = createClient();
  const db: Record<string, unknown> = {};
  if (patch.title !== undefined) db.title = patch.title.trim().slice(0, 180);
  if (patch.body !== undefined) db.body = patch.body.trim();
  if (patch.category !== undefined) db.category = patch.category;
  if (patch.isPinned !== undefined) db.is_pinned = patch.isPinned;
  if (patch.spaceId !== undefined) db.space_id = patch.spaceId || null;
  if (patch.listId !== undefined) db.list_id = patch.listId || null;

  const { error } = await supabase.from("posts").update(db).eq("id", postId);
  assertOk(error, "Could not update post.");
}

export async function deleteWorkspacePost(postId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("posts").delete().eq("id", postId);
  assertOk(error, "Could not delete post.");
}

export async function togglePostReaction(postId: string, emoji: string, currentlyReacted: boolean) {
  const userId = await requireUserId();
  const supabase = createClient();
  if (currentlyReacted) {
    const { error } = await supabase
      .from("post_reactions")
      .delete()
      .eq("post_id", postId)
      .eq("user_id", userId)
      .eq("emoji", emoji);
    assertOk(error, "Could not remove reaction.");
  } else {
    const { error } = await supabase
      .from("post_reactions")
      .insert({ post_id: postId, user_id: userId, emoji });
    if (error && error.code !== "23505") {
      assertOk(error, "Could not add reaction.");
    }
  }
}

export async function addPostComment(input: {
  postId: string;
  workspaceId: string;
  body: string;
  postTitle: string;
  postAuthorId: string;
}) {
  const userId = await requireUserId();
  const supabase = createClient();
  const cleanBody = input.body.trim();
  if (!cleanBody) throw new Error("Write a comment first.");

  const { error } = await supabase.from("post_comments").insert({
    post_id: input.postId,
    workspace_id: input.workspaceId,
    author_id: userId,
    body: cleanBody,
  });
  assertOk(error, "Could not post comment.");

  if (input.postAuthorId && input.postAuthorId !== userId) {
    await supabase.rpc("notify_workspace_member", {
      p_workspace_id: input.workspaceId,
      p_recipient_id: input.postAuthorId,
      p_kind: "post_comment",
      p_title: `New comment on "${input.postTitle}"`,
      p_body: cleanBody.slice(0, 220),
      p_href: `/${input.workspaceId}/posts`,
      p_metadata: { post_id: input.postId },
    });
  }
}

export async function deletePostComment(commentId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("post_comments").delete().eq("id", commentId);
  assertOk(error, "Could not delete comment.");
}
