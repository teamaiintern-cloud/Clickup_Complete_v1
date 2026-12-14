"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bold,
  Code,
  Eye,
  FolderKanban,
  Heading2,
  Italic,
  List as ListIcon,
  Megaphone,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { useWorkspacePermissions } from "@/hooks/useWorkspacePermissions";
import { createClient } from "@/lib/supabase/client";
import {
  addPostComment,
  createWorkspacePost,
  deletePostComment,
  deleteWorkspacePost,
  listWorkspacePosts,
  POST_CATEGORIES,
  POST_REACTION_EMOJIS,
  togglePostReaction,
  updateWorkspacePost,
  type PostCategory,
  type WorkspacePostRecord,
} from "@/lib/supabase/posts";
import { HubFrame, PrimaryButton, fieldClass } from "@/features/suite/HubFrame";
import { formatRelativeShort } from "@/lib/formatLabels";

const CATEGORY_BADGE_STYLES: Record<string, string> = {
  Announcement: "bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/25",
  "Project Update": "bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/25",
  Discussion: "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/25",
  Idea: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/25",
  "Release Note": "bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-300 border-fuchsia-500/25",
  Update: "bg-cu-accent-soft text-cu-accent-text border-cu-accent/25",
};

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**") && tok.endsWith("**")) {
      nodes.push(
        <strong key={`b-${idx++}`} className="font-semibold text-cu-text">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith("*") && tok.endsWith("*")) {
      nodes.push(
        <em key={`i-${idx++}`} className="italic text-cu-text">
          {tok.slice(1, -1)}
        </em>
      );
    } else if (tok.startsWith("`") && tok.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${idx++}`}
          className="rounded bg-cu-hover px-1.5 py-0.5 font-mono text-[11px] text-cu-accent-text"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    last = tokenRe.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function PostMarkdown({ body }: { body: string }) {
  const lines = body.split(/\r?\n/);
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-cu-text-secondary">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={`sp-${i}`} className="h-1" />;
        if (trimmed.startsWith("### ")) {
          return (
            <h4 key={`h3-${i}`} className="pt-1 text-xs font-semibold text-cu-text">
              {renderInlineMarkdown(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
          return (
            <h3 key={`h2-${i}`} className="pt-1 text-sm font-semibold text-cu-text">
              {renderInlineMarkdown(trimmed.replace(/^#+\s+/, ""))}
            </h3>
          );
        }
        if (/^[-*]\s+/.test(trimmed)) {
          return (
            <div key={`li-${i}`} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cu-accent" />
              <span className="min-w-0 flex-1">{renderInlineMarkdown(trimmed.replace(/^[-*]\s+/, ""))}</span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(trimmed)) {
          const num = trimmed.match(/^(\d+)\.\s+/)?.[1] || "1";
          return (
            <div key={`ol-${i}`} className="flex items-start gap-2 pl-1">
              <span className="shrink-0 font-semibold text-cu-text-muted">{num}.</span>
              <span className="min-w-0 flex-1">{renderInlineMarkdown(trimmed.replace(/^\d+\.\s+/, ""))}</span>
            </div>
          );
        }
        return <p key={`p-${i}`}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export default function PostsHub() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userId } = useCurrentAuthUser();
  const permissions = useWorkspacePermissions(workspaceId);
  const queryClient = useQueryClient();
  const rtSuffix = useId().replace(/[^a-zA-Z0-9]/g, "");

  // Filter / Search / Sort
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"All" | PostCategory>("All");
  const [scopeFilter, setScopeFilter] = useState<"all" | "pinned" | "mine">("all");
  const [sortBy, setSortBy] = useState<"newest" | "active">("newest");

  // Modal state (Create & Edit)
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<WorkspacePostRecord | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formCategory, setFormCategory] = useState<PostCategory>("Project Update");
  const [formBody, setFormBody] = useState("");
  const [formSpaceId, setFormSpaceId] = useState("");
  const [formListId, setFormListId] = useState("");
  const [formPinned, setFormPinned] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [saving, setSaving] = useState(false);

  // Per-post comments UI state
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const postsQuery = useQuery({
    queryKey: ["workspacePosts", workspaceId],
    queryFn: () => listWorkspacePosts(workspaceId),
    enabled: Boolean(workspaceId),
  });

  // Load human-readable Spaces & Lists for linking posts cleanly
  const hierarchyQuery = useQuery({
    queryKey: ["postsHierarchy", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data: spaces } = await supabase
        .from("spaces")
        .select("id, name")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null);
      const spaceRows = (spaces ?? []).map((s) => ({ id: String(s.id), name: String(s.name ?? "Space") }));
      const spaceIds = spaceRows.map((s) => s.id);
      let listRows: Array<{ id: string; name: string; spaceId: string }> = [];
      if (spaceIds.length > 0) {
        const { data: lists } = await supabase
          .from("lists")
          .select("id, name, space_id, is_personal")
          .in("space_id", spaceIds)
          .is("deleted_at", null);
        listRows = (lists ?? [])
          .filter((l) => !l.is_personal)
          .map((l) => ({ id: String(l.id), name: String(l.name ?? "List"), spaceId: String(l.space_id) }));
      }
      return { spaces: spaceRows, lists: listRows };
    },
    enabled: Boolean(workspaceId),
  });

  // Live Supabase Realtime sync for posts, reactions, and comments
  useEffect(() => {
    if (!workspaceId) return;
    const supabase = createClient();
    const ch = supabase
      .channel(`posts-hub:${workspaceId}:${rtSuffix}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "posts", filter: `workspace_id=eq.${workspaceId}` },
        () => void queryClient.invalidateQueries({ queryKey: ["workspacePosts", workspaceId] })
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "post_reactions" },
        () => void queryClient.invalidateQueries({ queryKey: ["workspacePosts", workspaceId] })
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "post_comments", filter: `workspace_id=eq.${workspaceId}` },
        () => void queryClient.invalidateQueries({ queryKey: ["workspacePosts", workspaceId] })
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [workspaceId, queryClient, rtSuffix]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["workspacePosts", workspaceId] });

  const openNewComposer = () => {
    setEditingPost(null);
    setFormTitle("");
    setFormCategory("Project Update");
    setFormBody("");
    setFormSpaceId("");
    setFormListId("");
    setFormPinned(false);
    setPreviewMode(false);
    setComposerOpen(true);
  };

  const openEditComposer = (post: WorkspacePostRecord) => {
    setEditingPost(post);
    setFormTitle(post.title);
    setFormCategory(post.category);
    setFormBody(post.body);
    setFormSpaceId(post.spaceId ?? "");
    setFormListId(post.listId ?? "");
    setFormPinned(post.isPinned);
    setPreviewMode(false);
    setComposerOpen(true);
  };

  const insertFormat = (snippet: string) => {
    setFormBody((prev) => (prev ? `${prev}${snippet}` : snippet.trimStart()));
  };

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formBody.trim()) {
      setError("Please add both a title and post content.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (editingPost) {
        await updateWorkspacePost(editingPost.id, {
          title: formTitle.trim(),
          body: formBody.trim(),
          category: formCategory,
          isPinned: permissions.isOwnerOrAdmin ? formPinned : editingPost.isPinned,
          spaceId: formSpaceId || null,
          listId: formListId || null,
        });
        toast.success("Post updated");
      } else {
        await createWorkspacePost({
          workspaceId,
          title: formTitle.trim(),
          body: formBody.trim(),
          category: formCategory,
          isPinned: permissions.isOwnerOrAdmin ? formPinned : false,
          spaceId: formSpaceId || null,
          listId: formListId || null,
        });
        toast.success("Post published to team feed");
      }
      setComposerOpen(false);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save post.");
    } finally {
      setSaving(false);
    }
  };

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [...(postsQuery.data ?? [])];

    if (categoryFilter !== "All") {
      list = list.filter((p) => p.category === categoryFilter);
    }
    if (scopeFilter === "pinned") {
      list = list.filter((p) => p.isPinned);
    } else if (scopeFilter === "mine") {
      list = list.filter((p) => p.authorId === userId);
    }
    if (q) {
      list = list.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.body.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q) ||
          (p.spaceName ?? "").toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      if (sortBy === "active") {
        const scoreA = a.comments.length * 2 + a.reactions.length;
        const scoreB = b.comments.length * 2 + b.reactions.length;
        if (scoreB !== scoreA) return scoreB - scoreA;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return list;
  }, [postsQuery.data, categoryFilter, scopeFilter, searchQuery, sortBy, userId]);

  const pinnedPosts = useMemo(() => filteredPosts.filter((p) => p.isPinned), [filteredPosts]);
  const regularPosts = useMemo(() => filteredPosts.filter((p) => !p.isPinned), [filteredPosts]);

  const renderPostCard = (post: WorkspacePostRecord) => {
    const canEdit = permissions.isOwnerOrAdmin || (Boolean(userId) && post.authorId === userId);
    const canPin = permissions.isOwnerOrAdmin;
    const isCommentsOpen = openCommentsPostId === post.id || post.comments.length > 0;
    const badgeClass = CATEGORY_BADGE_STYLES[post.category] ?? CATEGORY_BADGE_STYLES.Update;

    // Group reactions by emoji
    const reactionCounts = new Map<string, { count: number; mine: boolean }>();
    for (const r of post.reactions) {
      const cur = reactionCounts.get(r.emoji) ?? { count: 0, mine: false };
      cur.count += 1;
      if (r.userId === userId) cur.mine = true;
      reactionCounts.set(r.emoji, cur);
    }

    return (
      <article
        key={post.id}
        data-testid="post-card"
        data-post-id={post.id}
        data-pinned={post.isPinned ? "true" : "false"}
        className={`rounded-2xl border bg-cu-surface p-5 shadow-sm transition-colors ${
          post.isPinned ? "border-cu-accent/45 ring-1 ring-cu-accent/15" : "border-cu-border"
        }`}
      >
        {/* Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cu-accent-soft text-xs font-bold text-cu-accent-text">
              {initialsFor(post.authorName)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-cu-text">{post.authorName}</span>
                <span className="rounded-full border border-cu-border bg-cu-page px-1.5 py-0.2 text-[10px] font-medium text-cu-text-muted">
                  {post.authorRole}
                </span>
                <span className="text-[11px] text-cu-text-muted">· {formatRelativeShort(post.createdAt)}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {post.isPinned ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-cu-accent/15 px-2 py-0.5 text-[10px] font-semibold text-cu-accent-text">
                    <Pin className="h-2.5 w-2.5" /> Pinned
                  </span>
                ) : null}
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
                  {post.category}
                </span>
                {post.spaceName ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary">
                    <FolderKanban className="h-2.5 w-2.5 text-cu-text-muted" />
                    {post.spaceName}
                    {post.listName ? ` / ${post.listName}` : ""}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {canPin ? (
              <button
                type="button"
                data-testid={`post-pin-btn-${post.id}`}
                title={post.isPinned ? "Unpin post" : "Pin post to top"}
                onClick={() =>
                  void updateWorkspacePost(post.id, { isPinned: !post.isPinned })
                    .then(() => {
                      toast.success(post.isPinned ? "Post unpinned" : "Post pinned to highlights");
                      return refresh();
                    })
                    .catch((c) => setError(c instanceof Error ? c.message : "Could not toggle pin."))
                }
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-muted hover:text-cu-accent-text"
              >
                {post.isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              </button>
            ) : null}
            {canEdit ? (
              <>
                <button
                  type="button"
                  data-testid={`post-edit-btn-${post.id}`}
                  aria-label={`Edit ${post.title}`}
                  onClick={() => openEditComposer(post)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-muted hover:text-cu-text"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-testid={`post-delete-btn-${post.id}`}
                  aria-label={`Delete ${post.title}`}
                  onClick={() =>
                    void deleteWorkspacePost(post.id)
                      .then(() => {
                        toast.success("Post deleted");
                        return refresh();
                      })
                      .catch((c) => setError(c instanceof Error ? c.message : "Could not delete post."))
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-muted hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Title & Formatted Markdown Body */}
        <h3 className="mt-3 text-base font-semibold tracking-tight text-cu-text">{post.title}</h3>
        <div className="mt-2">
          <PostMarkdown body={post.body} />
        </div>

        {/* Emoji Reactions & Comments Toggle Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-cu-border pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {POST_REACTION_EMOJIS.map((emoji) => {
              const info = reactionCounts.get(emoji);
              const count = info?.count ?? 0;
              const mine = Boolean(info?.mine);
              return (
                <button
                  key={emoji}
                  type="button"
                  data-testid={`post-react-${post.id}-${emoji}`}
                  onClick={() =>
                    void togglePostReaction(post.id, emoji, mine)
                      .then(() => refresh())
                      .catch((c) => setError(c instanceof Error ? c.message : "Could not update reaction."))
                  }
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors ${
                    mine
                      ? "border-cu-accent bg-cu-accent-soft font-semibold text-cu-accent-text"
                      : count > 0
                        ? "border-cu-border bg-cu-page font-medium text-cu-text hover:bg-cu-hover"
                        : "border-transparent bg-cu-page/60 text-cu-text-muted hover:border-cu-border hover:bg-cu-hover"
                  }`}
                >
                  <span>{emoji}</span>
                  {count > 0 ? <span className="text-[11px]">{count}</span> : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid={`post-comments-toggle-${post.id}`}
            onClick={() => setOpenCommentsPostId(openCommentsPostId === post.id ? null : post.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cu-border bg-cu-page px-2.5 py-1 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>
              {post.comments.length} {post.comments.length === 1 ? "Comment" : "Comments"}
            </span>
          </button>
        </div>

        {/* Threaded Comments Section */}
        {isCommentsOpen ? (
          <div className="mt-3 space-y-2.5 border-t border-cu-border/70 pt-3">
            {post.comments.length > 0 ? (
              <ul className="space-y-2">
                {post.comments.map((c) => {
                  const canDelComment = permissions.isOwnerOrAdmin || c.authorId === userId;
                  return (
                    <li
                      key={c.id}
                      data-testid="post-comment-item"
                      className="flex items-start justify-between gap-2 rounded-xl border border-cu-border/70 bg-cu-page px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-cu-text">{c.authorName}</span>
                          <span className="text-[10px] text-cu-text-muted">{c.authorRole}</span>
                          <span className="text-[10px] text-cu-text-muted">· {formatRelativeShort(c.createdAt)}</span>
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap text-cu-text-secondary">{c.body}</p>
                      </div>
                      {canDelComment ? (
                        <button
                          type="button"
                          aria-label="Delete comment"
                          onClick={() =>
                            void deletePostComment(c.id)
                              .then(() => refresh())
                              .catch((err) => setError(err instanceof Error ? err.message : "Could not delete comment."))
                          }
                          className="shrink-0 rounded p-1 text-cu-text-muted hover:text-rose-500"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}

            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const draft = (commentDrafts[post.id] ?? "").trim();
                if (!draft) return;
                setCommentDrafts((prev) => ({ ...prev, [post.id]: "" }));
                void addPostComment({
                  postId: post.id,
                  workspaceId,
                  body: draft,
                  postTitle: post.title,
                  postAuthorId: post.authorId,
                })
                  .then(() => {
                    toast.success("Comment posted");
                    return refresh();
                  })
                  .catch((err) => setError(err instanceof Error ? err.message : "Could not post comment."));
              }}
            >
              <input
                data-testid={`post-comment-input-${post.id}`}
                className={`${fieldClass} h-8 flex-1`}
                value={commentDrafts[post.id] ?? ""}
                onChange={(e) =>
                  setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                }
                placeholder="Write a reply…"
                aria-label={`Reply to ${post.title}`}
              />
              <button
                type="submit"
                data-testid={`post-comment-submit-${post.id}`}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover"
              >
                <Send className="h-3 w-3" /> Reply
              </button>
            </form>
          </div>
        ) : null}
      </article>
    );
  };

  return (
    <HubFrame
      title="Posts"
      subtitle="Team announcements, project updates, release notes, and async discussions — synced in real time."
      error={error || (postsQuery.error instanceof Error ? postsQuery.error.message : "")}
      actions={
        <PrimaryButton type="button" data-testid="new-post-btn" onClick={openNewComposer}>
          <span className="inline-flex items-center gap-1.5">
            <Plus className="h-3.5 w-3.5" /> New Post
          </span>
        </PrimaryButton>
      }
    >
      {/* Search, Category Pills & Sort Toolbar */}
      <div className="mb-5 space-y-3 rounded-2xl border border-cu-border bg-cu-surface p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-cu-text-muted" />
            <input
              data-testid="posts-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search posts by title, content, author, or Space…"
              className="h-8 w-full rounded-lg border border-cu-border bg-cu-page pl-8 pr-3 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-cu-border bg-cu-page p-0.5 text-[11px]">
            {(
              [
                ["all", "All"],
                ["pinned", "Pinned"],
                ["mine", "My Posts"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setScopeFilter(id)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  scopeFilter === id
                    ? "bg-cu-accent text-white"
                    : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Sort posts"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "newest" | "active")}
            className="h-8 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
          >
            <option value="newest">Sort: Newest</option>
            <option value="active">Sort: Most Active</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(["All", ...POST_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              data-testid={`posts-category-${cat}`}
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                categoryFilter === cat
                  ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                  : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
            >
              {cat === "All" ? "All Posts" : `${cat}s`}
            </button>
          ))}
        </div>
      </div>

      {/* Pinned Highlights Section */}
      {pinnedPosts.length > 0 ? (
        <section className="mb-6 space-y-3" data-testid="pinned-posts-section">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cu-accent-text">
            <Pin className="h-3.5 w-3.5" /> Pinned Highlights ({pinnedPosts.length})
          </div>
          <div className="space-y-3">{pinnedPosts.map(renderPostCard)}</div>
        </section>
      ) : null}

      {/* Main Feed */}
      {filteredPosts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cu-border bg-cu-surface/60 px-6 py-12 text-center">
          <span className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-cu-accent-soft text-cu-accent-text">
            <Megaphone className="h-5 w-5" />
          </span>
          <h3 className="text-sm font-semibold text-cu-text">No posts match your filter yet</h3>
          <p className="mt-1 max-w-md text-xs text-cu-text-muted">
            Share an executive announcement, weekly sprint update, release note, or discussion prompt with your workspace.
          </p>
          <div className="mt-4">
            <PrimaryButton type="button" onClick={openNewComposer}>
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" /> Publish First Post
              </span>
            </PrimaryButton>
          </div>
        </div>
      ) : (
        <section className="space-y-3">
          {pinnedPosts.length > 0 && regularPosts.length > 0 ? (
            <div className="text-xs font-semibold uppercase tracking-wide text-cu-text-muted">
              Team Feed ({regularPosts.length})
            </div>
          ) : null}
          {regularPosts.map(renderPostCard)}
        </section>
      )}

      {/* New / Edit Post Modal */}
      {composerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          onClick={() => setComposerOpen(false)}
        >
          <div
            data-testid="post-composer-modal"
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-cu-border bg-cu-page shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-cu-border bg-cu-surface px-5 py-3.5">
              <h2 className="text-sm font-semibold text-cu-text">
                {editingPost ? "Edit Post" : "Create Team Post"}
              </h2>
              <button
                type="button"
                aria-label="Close post composer"
                onClick={() => setComposerOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSavePost(e)} className="space-y-3.5 p-5 text-xs">
              <div>
                <label className="mb-1 block font-medium text-cu-text">Headline</label>
                <input
                  data-testid="post-title-input"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g. Q2 Release Shipped — Key Highlights & Next Sprint Focus"
                  className={fieldClass}
                  required
                />
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-medium text-cu-text">Category</label>
                  <select
                    data-testid="post-category-select"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as PostCategory)}
                    className={fieldClass}
                  >
                    {POST_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-cu-text">Linked Space</label>
                  <select
                    value={formSpaceId}
                    onChange={(e) => {
                      setFormSpaceId(e.target.value);
                      setFormListId("");
                    }}
                    className={fieldClass}
                  >
                    <option value="">Workspace-wide</option>
                    {(hierarchyQuery.data?.spaces ?? []).map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-cu-text">Linked List</label>
                  <select
                    value={formListId}
                    onChange={(e) => setFormListId(e.target.value)}
                    className={fieldClass}
                  >
                    <option value="">None</option>
                    {(hierarchyQuery.data?.lists ?? [])
                      .filter((l) => !formSpaceId || l.spaceId === formSpaceId)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Formatting Toolbar + Preview Toggle */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Heading"
                      onClick={() => insertFormat("\n## Heading\n")}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                    >
                      <Heading2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Bold"
                      onClick={() => insertFormat(" **bold text** ")}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Italic"
                      onClick={() => insertFormat(" *italic text* ")}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                    >
                      <Italic className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Code"
                      onClick={() => insertFormat(" `code` ")}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                    >
                      <Code className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Bullet list"
                      onClick={() => insertFormat("\n- Key highlight\n- Next step")}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                    >
                      <ListIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewMode((v) => !v)}
                    className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-medium ${
                      previewMode
                        ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                        : "border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                    }`}
                  >
                    <Eye className="h-3 w-3" /> {previewMode ? "Edit" : "Preview"}
                  </button>
                </div>

                {previewMode ? (
                  <div className="min-h-[140px] rounded-xl border border-cu-border bg-cu-surface p-3.5">
                    {formBody.trim() ? (
                      <PostMarkdown body={formBody} />
                    ) : (
                      <p className="text-cu-text-muted">Nothing to preview yet…</p>
                    )}
                  </div>
                ) : (
                  <textarea
                    data-testid="post-body-input"
                    rows={6}
                    value={formBody}
                    onChange={(e) => setFormBody(e.target.value)}
                    placeholder="Write your update using Markdown (headings, **bold**, bullet points)…"
                    className="w-full rounded-xl border border-cu-border bg-cu-surface p-3 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
                    required
                  />
                )}
              </div>

              {permissions.isOwnerOrAdmin ? (
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-cu-border bg-cu-surface px-3 py-2 text-xs text-cu-text">
                  <input
                    type="checkbox"
                    data-testid="post-pin-checkbox"
                    checked={formPinned}
                    onChange={(e) => setFormPinned(e.target.checked)}
                    className="accent-cu-accent"
                  />
                  <Pin className="h-3.5 w-3.5 text-cu-accent-text" />
                  <span className="font-medium">Pin to Pinned Highlights at the top of Posts</span>
                </label>
              ) : null}

              <div className="flex justify-end gap-2 border-t border-cu-border pt-3">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="h-8 rounded-lg border border-cu-border bg-cu-surface px-3 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
                >
                  Cancel
                </button>
                <PrimaryButton type="submit" data-testid="post-submit-btn" disabled={saving}>
                  {saving ? "Saving…" : editingPost ? "Save Changes" : "Publish Post"}
                </PrimaryButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </HubFrame>
  );
}
