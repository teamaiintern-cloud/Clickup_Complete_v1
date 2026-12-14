"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles,
  CheckCircle2,
  XCircle,
  RotateCcw,
  FileText,
  Wand2,
  Inbox,
  MessageSquare,
  Plus,
  Play,
  SendHorizontal,
  Copy,
  Check,
  RefreshCw,
  PanelLeft,
  Search,
  ListTodo,
  ChevronDown,
  Database,
  Brain,
  Trash2,
  Pencil,
  ExternalLink,
  PenTool,
  LayoutDashboard,
  Calendar,
  Target,
  Zap,
  BookmarkCheck,
  X,
  Bot,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { createSkill, listSkills } from "@/lib/supabase/shell";
import { listWorkspaceTasks } from "@/lib/supabase/suite";
import {
  approveAiProposalRpc,
  createAiProposal,
  listAiProposals,
  rejectAiProposal,
  undoAiProposalRpc,
} from "@/lib/supabase/phase5";
import { HubFrame, PrimaryButton, fieldClass } from "@/features/suite/HubFrame";
import { formatKeyValueSummary, formatPriorityLabel, formatStatusLabel } from "@/lib/formatLabels";
import { streamBrainChat } from "@/lib/ai/streamClient";
import { invalidateWorkspaceActionCaches } from "@/lib/ai/cacheInvalidation";

type Citation = {
  type: "task" | "doc" | "space" | "list" | "dashboard" | "goal";
  id: string;
  title: string;
  meta: string;
};

type BrainActionCard = {
  entityType: string;
  title: string;
  subtitle?: string;
  href?: string;
  badges?: string[];
  details?: Record<string, string>;
};

type BrainThread = {
  id: string;
  title: string;
  summary?: string | null;
  created_at: string;
  updated_at: string;
};

type BrainMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  agent_used?: string | null;
  action_cards?: BrainActionCard[] | null;
  created_at?: string;
};

type LongTermMemory = {
  id: string;
  scope: "user" | "workspace";
  category: string;
  content: string;
  importance: number;
  created_at?: string;
  updated_at?: string;
};

const DEFAULT_BRAIN_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_BRAIN_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"];

const STARTER_ACTION_CHIPS = [
  {
    icon: ListTodo,
    title: "Create a prioritized task",
    subtitle: "Set due date, 2h estimate, priority & assignee automatically",
    prompt: "Create a High priority task called Finalize Q1 Launch Plan due next Friday with a 2h estimate",
  },
  {
    icon: PenTool,
    title: "Generate a Whiteboard diagram",
    subtitle: "Auto-layout shapes & smart connected arrows on canvas",
    prompt: "Create a System Architecture whiteboard with Client App, API Gateway, and Postgres Database connected by arrows",
  },
  {
    icon: LayoutDashboard,
    title: "Build a live Dashboard",
    subtitle: "Create KPI counters, status & priority charts in one click",
    prompt: "Create an Executive Project Dashboard with task status and priority widgets",
  },
  {
    icon: Brain,
    title: "Teach Brain a team habit",
    subtitle: "Persist a preference into Long-Term Brain Memory",
    prompt: "Remember that my team always runs weekly sprint demos on Thursdays at 2 PM",
  },
];

async function postMemoryApi<T>(payload: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/ai/tools/memory", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || "Brain Memory request failed.");
  }
  return data;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${k++}`} className="font-semibold text-cu-text">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={`i-${k++}`} className="italic text-cu-text">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${k++}`}
          className="rounded bg-cu-hover px-1.5 py-0.5 font-mono text-[11px] text-cu-accent-text"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = tokenRe.lastIndex;
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-cu-border bg-cu-surface-alt">
      <div className="flex items-center justify-between border-b border-cu-border px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-cu-text-muted">
        <span>{lang || "code"}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
          onClick={() => {
            void navigator.clipboard?.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-cu-text">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function BrainMarkdown({ content }: { content: string }) {
  const segments = useMemo(() => {
    const out: Array<{ type: "text" | "code"; lang?: string; body: string }> = [];
    const fenceRe = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = fenceRe.exec(content)) !== null) {
      if (m.index > last) {
        out.push({ type: "text", body: content.slice(last, m.index) });
      }
      out.push({ type: "code", lang: m[1] || "", body: m[2].replace(/\n$/, "") });
      last = fenceRe.lastIndex;
    }
    if (last < content.length) {
      out.push({ type: "text", body: content.slice(last) });
    }
    return out;
  }, [content]);

  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-cu-text">
      {segments.map((seg, sIdx) => {
        if (seg.type === "code") {
          return <CodeBlock key={`code-${sIdx}`} lang={seg.lang || ""} code={seg.body} />;
        }
        const lines = seg.body.split(/\r?\n/);
        return (
          <div key={`txt-${sIdx}`} className="space-y-1">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={`sp-${lIdx}`} className="h-1" />;
              if (trimmed.startsWith("#### ")) {
                return (
                  <h5 key={`h4-${lIdx}`} className="pt-1 text-xs font-semibold text-cu-text">
                    {renderInlineMarkdown(trimmed.slice(5))}
                  </h5>
                );
              }
              if (trimmed.startsWith("### ")) {
                return (
                  <h4 key={`h3-${lIdx}`} className="pt-1 text-[13px] font-semibold text-cu-text">
                    {renderInlineMarkdown(trimmed.slice(4))}
                  </h4>
                );
              }
              if (trimmed.startsWith("## ")) {
                return (
                  <h3 key={`h2-${lIdx}`} className="pt-1 text-sm font-semibold text-cu-text">
                    {renderInlineMarkdown(trimmed.slice(3))}
                  </h3>
                );
              }
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={`li-${lIdx}`} className="flex items-start gap-2 pl-1">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cu-accent" />
                    <span className="min-w-0 flex-1">{renderInlineMarkdown(trimmed.replace(/^[-*]\s+/, ""))}</span>
                  </div>
                );
              }
              if (/^\d+\.\s+/.test(trimmed)) {
                const num = trimmed.match(/^(\d+)\.\s+/)?.[1] || "1";
                return (
                  <div key={`ol-${lIdx}`} className="flex items-start gap-2 pl-1">
                    <span className="shrink-0 font-semibold text-cu-text-muted">{num}.</span>
                    <span className="min-w-0 flex-1">{renderInlineMarkdown(trimmed.replace(/^\d+\.\s+/, ""))}</span>
                  </div>
                );
              }
              return <p key={`p-${lIdx}`}>{renderInlineMarkdown(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
}

function getEntityIcon(entityType: string) {
  switch (entityType) {
    case "task":
      return ListTodo;
    case "whiteboard":
      return PenTool;
    case "dashboard":
      return LayoutDashboard;
    case "doc":
      return FileText;
    case "meeting":
      return Calendar;
    case "goal":
      return Target;
    case "automation":
      return Zap;
    case "memory":
      return BookmarkCheck;
    default:
      return Sparkles;
  }
}

function ActionCardView({ card }: { card: BrainActionCard }) {
  const Icon = getEntityIcon(card.entityType);
  const detailsEntries = Object.entries(card.details ?? {}).filter(([, v]) => Boolean(v));
  return (
    <div
      data-testid="brain-action-card"
      data-entity-type={card.entityType}
      className="mt-3 rounded-xl border border-cu-border bg-cu-surface p-3 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cu-accent/15 text-cu-accent-text">
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-cu-text">{card.title}</div>
            {card.subtitle ? (
              <div className="mt-0.5 text-[11px] text-cu-text-muted">{card.subtitle}</div>
            ) : null}
          </div>
        </div>
        {card.href ? (
          <Link
            href={card.href}
            data-testid="brain-action-open"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-cu-accent px-2.5 py-1.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
          >
            <span>Open in Workspace</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
        ) : null}
      </div>

      {card.badges && card.badges.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {card.badges.map((badge, idx) => (
            <span
              key={`${badge}-${idx}`}
              className="rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] font-medium text-cu-text-secondary"
            >
              {badge}
            </span>
          ))}
        </div>
      ) : null}

      {detailsEntries.length > 0 ? (
        <dl className="mt-2.5 grid gap-1.5 border-t border-cu-border/70 pt-2 text-[11px] sm:grid-cols-2">
          {detailsEntries.map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <dt className="shrink-0 font-medium text-cu-text-muted">{k}:</dt>
              <dd className="min-w-0 truncate font-medium text-cu-text">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

export default function AiHubPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"chat" | "inbox" | "writer" | "skills">("chat");
  const [selectedModel, setSelectedModel] = useState<string>(DEFAULT_BRAIN_MODEL);
  const [availableModels, setAvailableModels] = useState<string[]>(DEFAULT_BRAIN_MODELS);
  const [selectedThreadId, setSelectedThreadId] = useState("");
  const [threadFilter, setThreadFilter] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingThreadTitle, setEditingThreadTitle] = useState("");
  const [newMemoryText, setNewMemoryText] = useState("");
  const [newMemoryScope, setNewMemoryScope] = useState<"user" | "workspace">("user");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);
  const [streamingTurn, setStreamingTurn] = useState<{
    userText: string;
    statusText: string;
    assistantText: string;
    agentUsed: string;
    actionCards: BrainActionCard[];
    errorText?: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [lastApiModel, setLastApiModel] = useState<string>(DEFAULT_BRAIN_MODEL);
  const [isLiveConnected, setIsLiveConnected] = useState<boolean | null>(null);

  // Sync active configured Gemini model dynamically from GET /api/ai/chat
  useEffect(() => {
    let active = true;
    fetch("/api/ai/chat")
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg: { model?: string; models?: string[] } | null) => {
        if (!active || !cfg) return;
        if (typeof cfg.model === "string" && cfg.model.trim()) {
          setSelectedModel(cfg.model.trim());
          setLastApiModel(cfg.model.trim());
        }
        if (Array.isArray(cfg.models) && cfg.models.length > 0) {
          setAvailableModels(cfg.models.filter((m): m is string => typeof m === "string" && m.trim().length > 0));
        }
      })
      .catch(() => {
        // Keep default gemini-3.5-flash-lite cleanly
      });
    return () => {
      active = false;
    };
  }, []);

  // AI Inbox proposal builder
  const [proposalTaskId, setProposalTaskId] = useState("");
  const [proposalAction, setProposalAction] = useState<"update_task_status" | "update_task_priority">("update_task_status");
  const [proposalTargetVal, setProposalTargetVal] = useState("completed");
  const [proposalMode, setProposalMode] = useState<"suggest" | "apply">("suggest");

  // AI Writer / Fields
  const [writerPrompt, setWriterPrompt] = useState("");
  const [writerTaskId, setWriterTaskId] = useState("");
  const [writerOutput, setWriterOutput] = useState("");

  // Skills
  const [skillTitle, setSkillTitle] = useState("");
  const [skillPrompt, setSkillPrompt] = useState("");

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const searchParams = useSearchParams();
  const initialPromptParam = searchParams.get("prompt") || "";
  const appliedPromptRef = useRef("");

  // Persist active thread selection across page reloads (Short-Term Memory continuity)
  const storageKey = workspaceId ? `cu_brain_thread_${workspaceId}` : "";
  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = window.sessionStorage.getItem(storageKey);
      if (saved) setSelectedThreadId(saved);
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  const selectThread = (id: string) => {
    setSelectedThreadId(id);
    if (storageKey) {
      try {
        if (id) window.sessionStorage.setItem(storageKey, id);
        else window.sessionStorage.removeItem(storageKey);
      } catch {
        // ignore storage errors
      }
    }
  };

  useEffect(() => {
    if (initialPromptParam && appliedPromptRef.current !== initialPromptParam) {
      appliedPromptRef.current = initialPromptParam;
      setPrompt(initialPromptParam);
    }
  }, [initialPromptParam]);

  // --- QUERIES (Short-Term Threads, Messages, Long-Term Memories, Workspace Context) ---
  const threadsQuery = useQuery({
    queryKey: ["brainThreads", workspaceId],
    queryFn: async () => {
      const res = await postMemoryApi<{ threads: BrainThread[] }>({
        action: "list_threads",
        workspaceId,
      });
      return res.threads ?? [];
    },
    enabled: Boolean(workspaceId),
  });

  const activeThreadId = useMemo(() => {
    const list = threadsQuery.data ?? [];
    if (selectedThreadId && list.some((t) => t.id === selectedThreadId)) {
      return selectedThreadId;
    }
    return selectedThreadId || list[0]?.id || "";
  }, [selectedThreadId, threadsQuery.data]);

  const messagesQuery = useQuery({
    queryKey: ["brainMessages", workspaceId, activeThreadId],
    queryFn: async () => {
      const res = await postMemoryApi<{ messages: BrainMessage[] }>({
        action: "get_thread",
        workspaceId,
        threadId: activeThreadId,
      });
      return res.messages ?? [];
    },
    enabled: Boolean(workspaceId && activeThreadId),
  });

  const memoriesQuery = useQuery({
    queryKey: ["brainMemories", workspaceId],
    queryFn: async () => {
      const res = await postMemoryApi<{ memories: LongTermMemory[] }>({
        action: "list_memories",
        workspaceId,
      });
      return res.memories ?? [];
    },
    enabled: Boolean(workspaceId),
  });

  const skills = useQuery({
    queryKey: ["skills", workspaceId],
    queryFn: () => listSkills(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const tasks = useQuery({
    queryKey: ["workspaceTasks", workspaceId],
    queryFn: () => listWorkspaceTasks(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const proposals = useQuery({
    queryKey: ["aiProposals", workspaceId],
    queryFn: () => listAiProposals(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const filteredThreads = useMemo(() => {
    const q = threadFilter.trim().toLowerCase();
    const list = threadsQuery.data ?? [];
    if (!q) return list;
    return list.filter((c) => c.title.toLowerCase().includes(q));
  }, [threadsQuery.data, threadFilter]);

  const userMemories = useMemo(
    () => (memoriesQuery.data ?? []).filter((m) => m.scope === "user"),
    [memoriesQuery.data]
  );
  const workspaceMemories = useMemo(
    () => (memoriesQuery.data ?? []).filter((m) => m.scope === "workspace"),
    [memoriesQuery.data]
  );

  const currentMessages = messagesQuery.data ?? [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [currentMessages.length, streamingTurn?.assistantText, streamingTurn?.statusText, busy]);

  // --- CHAT SEND (True SSE Streaming -> TypeScript LangGraph + Live Gemini + Vector RAG) ---
  const sendChatMessage = async (textOverride?: string) => {
    const clean = (textOverride ?? prompt).trim();
    if (!clean || busy || creatingThread || !workspaceId) return;
    setError("");
    setBusy(true);
    setPrompt("");
    setStreamingTurn({
      userText: clean,
      statusText: "Understanding your request...",
      assistantText: "",
      agentUsed: "Brain Assistant",
      actionCards: [],
    });

    try {
      const priorHistory = currentMessages.slice(-14).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      let streamedReply = "";
      const streamedCards: BrainActionCard[] = [];

      const donePayload = await streamBrainChat(
        {
          message: clean,
          model: selectedModel,
          workspaceId,
          mode: "chat",
          threadId: activeThreadId || undefined,
          history: priorHistory,
        },
        {
          onMeta: (cites, activeModel) => {
            setCitations(cites);
            if (activeModel) setLastApiModel(activeModel);
          },
          onStatus: (statusText) => {
            setStreamingTurn((prev) => (prev ? { ...prev, statusText } : prev));
          },
          onToken: (chunk) => {
            streamedReply += chunk;
            setStreamingTurn((prev) =>
              prev ? { ...prev, statusText: "", assistantText: prev.assistantText + chunk } : prev
            );
          },
          onAction: (card) => {
            streamedCards.push(card);
            setStreamingTurn((prev) =>
              prev ? { ...prev, actionCards: [...prev.actionCards, card] } : prev
            );
            // Invalidate workspace TanStack Query caches immediately so SPA clicks
            // ("Open in Workspace" -> List / Gantt / Task Modal / Whiteboard / Dashboard)
            // ALWAYS display fresh DB rows instead of stale pre-edit cache!
            void invalidateWorkspaceActionCaches(queryClient, workspaceId, [card]);
          },
        }
      );

      if (donePayload.apiModel) setLastApiModel(donePayload.apiModel);
      if (donePayload.model) setSelectedModel(donePayload.model);
      if (typeof donePayload.connected === "boolean") setIsLiveConnected(donePayload.connected);

      const finalReply = donePayload.reply || streamedReply || "Done.";
      const finalAgent = donePayload.agentUsed || "Brain Assistant";
      const finalCards =
        Array.isArray(donePayload.actionCards) && donePayload.actionCards.length > 0
          ? donePayload.actionCards
          : streamedCards;
      const resolvedThread = donePayload.threadId || activeThreadId;

      // Immediately seed React Query cache with the completed turn BEFORE clearing
      // `streamingTurn`, guaranteeing the chat NEVER flashes or resets to empty!
      if (resolvedThread) {
        const nowIso = new Date().toISOString();
        queryClient.setQueryData<BrainMessage[]>(
          ["brainMessages", workspaceId, resolvedThread],
          (prev) => [
            ...(prev ?? []),
            {
              id: `local-u-${Date.now()}`,
              role: "user",
              content: clean,
              created_at: nowIso,
            },
            {
              id: `local-a-${Date.now() + 1}`,
              role: "assistant",
              content: finalReply,
              agent_used: finalAgent,
              action_cards: finalCards,
              created_at: nowIso,
            },
          ]
        );
        selectThread(resolvedThread);
      }

      setStreamingTurn(null);

      // Background-sync canonical DB IDs, threads, Long-Term memories, and ALL affected workspace views
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["brainThreads", workspaceId] }),
        resolvedThread
          ? queryClient.invalidateQueries({ queryKey: ["brainMessages", workspaceId, resolvedThread] })
          : Promise.resolve(),
        queryClient.invalidateQueries({ queryKey: ["brainMemories", workspaceId] }),
        invalidateWorkspaceActionCaches(queryClient, workspaceId, finalCards),
      ]);
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Could not send message.";
      setError(msg);
      setStreamingTurn((prev) =>
        prev ? { ...prev, statusText: "", errorText: msg } : null
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRetryLast = () => {
    for (let i = currentMessages.length - 1; i >= 0; i--) {
      if (currentMessages[i].role === "user") {
        void sendChatMessage(currentMessages[i].content);
        return;
      }
    }
  };

  const handleNewChat = async () => {
    if (creatingThread || !workspaceId) return;
    setError("");
    setCreatingThread(true);
    try {
      const res = await postMemoryApi<{ thread: BrainThread }>({
        action: "create_thread",
        workspaceId,
        title: "New conversation",
      });
      if (res.thread?.id) {
        queryClient.setQueryData<BrainThread[]>(["brainThreads", workspaceId], (prev) => [
          res.thread,
          ...(prev ?? []).filter((t) => t.id !== res.thread.id),
        ]);
        queryClient.setQueryData<BrainMessage[]>(["brainMessages", workspaceId, res.thread.id], []);
        selectThread(res.thread.id);
        setCitations([]);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create a new chat.");
    } finally {
      setCreatingThread(false);
    }
  };

  const handleRenameThread = async (threadId: string) => {
    const trimmed = editingThreadTitle.trim();
    if (!trimmed) {
      setEditingThreadId(null);
      return;
    }
    try {
      await postMemoryApi({
        action: "rename_thread",
        workspaceId,
        threadId,
        title: trimmed,
      });
      setEditingThreadId(null);
      await queryClient.invalidateQueries({ queryKey: ["brainThreads", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not rename thread.");
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await postMemoryApi({
        action: "delete_thread",
        workspaceId,
        threadId,
      });
      if (activeThreadId === threadId) {
        selectThread("");
      }
      await queryClient.invalidateQueries({ queryKey: ["brainThreads", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete thread.");
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newMemoryText.trim();
    if (!clean || !workspaceId) return;
    setError("");
    try {
      await postMemoryApi({
        action: "save_memory",
        workspaceId,
        content: clean,
        scope: newMemoryScope,
        category: newMemoryScope === "workspace" ? "team_convention" : "preference",
        importance: 5,
      });
      setNewMemoryText("");
      await queryClient.invalidateQueries({ queryKey: ["brainMemories", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save memory.");
    }
  };

  const handleDeleteMemory = async (memoryId: string) => {
    try {
      await postMemoryApi({
        action: "delete_memory",
        workspaceId,
        memoryId,
      });
      await queryClient.invalidateQueries({ queryKey: ["brainMemories", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete memory.");
    }
  };

  const runWriterOrFields = async (mode: "writer" | "fields") => {
    setError("");
    setBusy(true);
    try {
      const targetTask = (tasks.data ?? []).find((t) => t.id === writerTaskId);
      const message =
        mode === "fields" && targetTask
          ? `Generate AI Fields (Executive Summary, Risk Level, Next Action) for task "${targetTask.name}" (status: ${formatStatusLabel(targetTask.status)}, priority: ${formatPriorityLabel(targetTask.priority)}).`
          : writerPrompt.trim() || "Write a crisp sprint release note summarizing completed engineering work.";
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, model: selectedModel, workspaceId, mode }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "AI generation failed.");
      setWriterOutput(data.reply || "");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate AI content.");
    } finally {
      setBusy(false);
    }
  };

  const generateProposal = async () => {
    const task = (tasks.data ?? []).find((t) => t.id === proposalTaskId) ?? (tasks.data ?? [])[0];
    if (!task) {
      setError("Create at least one task in this workspace before generating an AI proposal.");
      return;
    }
    setError("");
    try {
      const afterState =
        proposalAction === "update_task_status"
          ? { status: proposalTargetVal }
          : { priority: proposalTargetVal };
      const summary =
        proposalAction === "update_task_status"
          ? `Move "${task.name}" status from ${formatStatusLabel(task.status)} → ${formatStatusLabel(proposalTargetVal)}`
          : `Set "${task.name}" priority from ${formatPriorityLabel(task.priority)} → ${formatPriorityLabel(proposalTargetVal)}`;

      await createAiProposal({
        workspaceId,
        mode: proposalMode,
        actionType: proposalAction,
        targetId: task.id,
        summary,
        beforeState: { status: task.status, priority: task.priority, task_name: task.name },
        afterState,
        provider: "gemini",
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["aiProposals", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create AI proposal.");
    }
  };

  const activeThreadTitle =
    (threadsQuery.data ?? []).find((t) => t.id === activeThreadId)?.title || "ClickUp Brain Chat";
  const totalMemories = (memoriesQuery.data ?? []).length;

  return (
    <HubFrame
      title="ClickUp Brain"
      subtitle="Multi-agent AI powered by TypeScript LangGraph — real workspace actions, Short-Term Threads & Long-Term Memory."
      error={error}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-cu-border bg-cu-surface p-0.5 text-xs">
            <button
              type="button"
              data-testid="ai-tab-chat"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                tab === "chat"
                  ? "bg-cu-accent text-white shadow-sm"
                  : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
              onClick={() => setTab("chat")}
            >
              <MessageSquare className="h-3.5 w-3.5" /> Brain Chat
            </button>
            <button
              type="button"
              data-testid="ai-tab-inbox"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                tab === "inbox"
                  ? "bg-cu-accent text-white shadow-sm"
                  : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
              onClick={() => setTab("inbox")}
            >
              <Inbox className="h-3.5 w-3.5" /> AI Inbox ({(proposals.data ?? []).filter((p) => p.status === "pending").length})
            </button>
            <button
              type="button"
              data-testid="ai-tab-writer"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                tab === "writer"
                  ? "bg-cu-accent text-white shadow-sm"
                  : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
              onClick={() => setTab("writer")}
            >
              <Wand2 className="h-3.5 w-3.5" /> Writer & Fields
            </button>
            <button
              type="button"
              data-testid="ai-tab-skills"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                tab === "skills"
                  ? "bg-cu-accent text-white shadow-sm"
                  : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
              }`}
              onClick={() => setTab("skills")}
            >
              <Sparkles className="h-3.5 w-3.5" /> Skills
            </button>
          </div>
        </div>
      }
    >
      {/* TAB 1: CLICKUP BRAIN MULTI-AGENT CHAT + SHORT-TERM THREADS + LONG-TERM MEMORY DRAWER */}
      {tab === "chat" ? (
        <div
          data-testid="brain-chat-workspace"
          className="flex min-h-[560px] flex-col overflow-hidden rounded-2xl border border-cu-border bg-cu-surface shadow-sm lg:h-[calc(100vh-185px)] lg:flex-row"
        >
          {/* Left Short-Term Memory Thread Sidebar */}
          {sidebarOpen ? (
            <aside className="flex w-full shrink-0 flex-col border-b border-cu-border bg-cu-page/60 p-3 lg:w-64 lg:border-b-0 lg:border-r">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-500 via-violet-500 to-indigo-500 text-white shadow-sm">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-semibold text-cu-text">Brain Threads</span>
                </div>
                <button
                  type="button"
                  data-testid="brain-new-chat-btn"
                  disabled={creatingThread || busy}
                  onClick={() => void handleNewChat()}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2 text-[11px] font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text disabled:opacity-45"
                >
                  <Plus className="h-3 w-3" /> {creatingThread ? "Creating…" : "New Chat"}
                </button>
              </div>

              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-cu-text-muted" />
                <input
                  type="text"
                  value={threadFilter}
                  onChange={(e) => setThreadFilter(e.target.value)}
                  placeholder="Search threads…"
                  aria-label="Search Brain threads"
                  className="h-7 w-full rounded-md border border-cu-border bg-cu-surface pl-8 pr-2.5 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
                />
              </div>

              <ul className="max-h-40 space-y-1 overflow-y-auto text-xs lg:max-h-none lg:flex-1">
                {filteredThreads.length === 0 ? (
                  <li className="rounded-md px-2 py-3 text-center text-[11px] text-cu-text-muted">
                    No threads yet. Ask Brain below to start one.
                  </li>
                ) : (
                  filteredThreads.map((thread) => {
                    const isEditing = editingThreadId === thread.id;
                    const isActive = thread.id === activeThreadId;
                    return (
                      <li key={thread.id} data-testid="brain-thread-item" className="group flex items-center gap-1">
                        {isEditing ? (
                          <form
                            className="flex w-full items-center gap-1"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleRenameThread(thread.id);
                            }}
                          >
                            <input
                              type="text"
                              value={editingThreadTitle}
                              onChange={(e) => setEditingThreadTitle(e.target.value)}
                              autoFocus
                              className="h-7 min-w-0 flex-1 rounded-md border border-cu-accent bg-cu-surface px-2 text-xs text-cu-text focus:outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Save thread title"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-cu-accent text-white"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => selectThread(thread.id)}
                              className={`flex min-w-0 flex-1 items-center gap-2 truncate rounded-lg px-2.5 py-2 text-left transition-colors ${
                                isActive
                                  ? "bg-cu-accent/12 font-semibold text-cu-accent-text"
                                  : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                              }`}
                            >
                              <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                              <span className="truncate">{thread.title}</span>
                            </button>
                            <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                              <button
                                type="button"
                                aria-label="Rename thread"
                                onClick={() => {
                                  setEditingThreadId(thread.id);
                                  setEditingThreadTitle(thread.title);
                                }}
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                aria-label="Delete thread"
                                onClick={() => void handleDeleteThread(thread.id)}
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-cu-text-muted hover:bg-red-500/10 hover:text-red-500"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </>
                        )}
                      </li>
                    );
                  })
                )}
              </ul>
            </aside>
          ) : null}

          {/* Main Brain Conversation Canvas */}
          <section className="flex min-w-0 flex-1 flex-col bg-cu-surface">
            {/* Compact Canvas Subheader with Brain Memory Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cu-border px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSidebarOpen((v) => !v)}
                  aria-label="Toggle Brain threads sidebar"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                </button>
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-cu-text">{activeThreadTitle}</span>
                  <span
                    data-testid="brain-active-model-badge"
                    className="shrink-0 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] font-medium text-cu-text-muted"
                  >
                    {selectedModel}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-cu-text-muted">
                <span className="hidden items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 sm:inline-flex">
                  <Database className="h-3 w-3 text-cu-accent-text" />
                  {(tasks.data ?? []).length} tasks in context
                </span>
                {isLiveConnected === true ? (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-600 dark:text-emerald-400">
                    Live ({lastApiModel})
                  </span>
                ) : null}
                <button
                  type="button"
                  data-testid="brain-memory-toggle"
                  onClick={() => setMemoryDrawerOpen((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
                    memoryDrawerOpen
                      ? "border-cu-accent bg-cu-accent/15 text-cu-accent-text"
                      : "border-cu-border bg-cu-page text-cu-text-secondary hover:border-cu-accent hover:text-cu-text"
                  }`}
                >
                  <Brain className="h-3.5 w-3.5" />
                  <span>Brain Memory</span>
                  <span className="rounded-full bg-cu-accent/15 px-1.5 py-0.2 text-[10px] font-semibold text-cu-accent-text">
                    {totalMemories}
                  </span>
                </button>
              </div>
            </div>

            {/* Scrollable Messages or Welcome State */}
            <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
              {currentMessages.length === 0 && !streamingTurn && !busy ? (
                <div className="mx-auto flex max-w-2xl flex-col items-center py-6 text-center">
                  <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-indigo-500 text-white shadow-md">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <h2 className="text-lg font-semibold tracking-tight text-cu-text">
                    Hi, what can ClickUp Brain build or answer today?
                  </h2>
                  <p className="mt-1 max-w-lg text-xs text-cu-text-secondary">
                    Ask anything — create tasks with timelines and estimates, draw connected Whiteboards, build Dashboards, remember your team preferences, or chat naturally.
                  </p>

                  <div className="mt-6 grid w-full gap-2.5 text-left sm:grid-cols-2">
                    {STARTER_ACTION_CHIPS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.title}
                          type="button"
                          data-testid="brain-suggested-prompt"
                          onClick={() => void sendChatMessage(item.prompt)}
                          className="group flex items-start gap-3 rounded-xl border border-cu-border bg-cu-page p-3 text-left transition-all hover:border-cu-accent hover:bg-cu-hover"
                        >
                          <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cu-accent/12 text-cu-accent-text group-hover:bg-cu-accent group-hover:text-white">
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-cu-text">{item.title}</span>
                            <span className="mt-0.5 block text-[11px] text-cu-text-muted">{item.subtitle}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="mx-auto max-w-3xl space-y-4">
                  {currentMessages.map((msg) => {
                    const isAssistant = msg.role === "assistant";
                    const cards = Array.isArray(msg.action_cards) ? msg.action_cards : [];
                    return (
                      <div
                        key={msg.id}
                        data-testid={isAssistant ? "brain-assistant-message" : "brain-user-message"}
                        className={`flex gap-3 ${isAssistant ? "items-start" : "justify-end"}`}
                      >
                        {isAssistant ? (
                          <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-500 via-violet-500 to-indigo-500 text-white shadow-sm">
                            <Sparkles className="h-3.5 w-3.5" />
                          </span>
                        ) : null}

                        <div
                          className={`min-w-0 max-w-[88%] rounded-2xl px-4 py-3 ${
                            isAssistant
                              ? "flex-1 border border-cu-border bg-cu-page text-cu-text"
                              : "bg-cu-accent text-white"
                          }`}
                        >
                          {isAssistant ? (
                            <>
                              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-cu-text">ClickUp Brain</span>
                                  <span
                                    data-testid="brain-agent-badge"
                                    className="inline-flex items-center gap-1 rounded-full bg-cu-accent/12 px-2 py-0.5 text-[10px] font-medium text-cu-accent-text"
                                  >
                                    <Bot className="h-2.5 w-2.5" />
                                    {msg.agent_used || "Brain Assistant"}
                                  </span>
                                </div>
                                <span className="rounded bg-cu-surface px-1.5 py-0.5 font-mono text-[10px] text-cu-text-muted">
                                  {selectedModel}
                                </span>
                              </div>
                              <BrainMarkdown content={msg.content} />
                              {cards.map((card, cIdx) => (
                                <ActionCardView key={`${msg.id}-card-${cIdx}`} card={card} />
                              ))}
                              <div className="mt-2.5 flex items-center gap-1.5 border-t border-cu-border/70 pt-2">
                                <button
                                  type="button"
                                  aria-label="Copy response"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(msg.content);
                                    setCopiedMsgId(msg.id);
                                    setTimeout(() => setCopiedMsgId(null), 1500);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <Check className="h-3 w-3 text-emerald-500" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                  {copiedMsgId === msg.id ? "Copied" : "Copy"}
                                </button>
                                <button
                                  type="button"
                                  aria-label="Retry response"
                                  disabled={busy}
                                  onClick={handleRetryLast}
                                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-cu-text-muted hover:bg-cu-hover hover:text-cu-text disabled:opacity-40"
                                >
                                  <RefreshCw className="h-3 w-3" /> Retry
                                </button>
                              </div>
                            </>
                          ) : (
                            <div className="whitespace-pre-wrap text-[13px] leading-relaxed">{msg.content}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {streamingTurn ? (
                    <>
                      <div data-testid="brain-user-message" className="flex justify-end gap-3">
                        <div className="max-w-[88%] rounded-2xl bg-cu-accent px-4 py-3 text-white">
                          <div className="whitespace-pre-wrap text-[13px] leading-relaxed">
                            {streamingTurn.userText}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-start gap-3"
                        data-testid={streamingTurn.assistantText ? "brain-streaming-message" : "brain-thinking-indicator"}
                      >
                        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-500 via-violet-500 to-indigo-500 text-white shadow-sm">
                          <Sparkles className={`h-3.5 w-3.5 ${busy ? "animate-pulse" : ""}`} />
                        </span>
                        <div className="min-w-0 flex-1 max-w-[88%] rounded-2xl border border-cu-border bg-cu-page px-4 py-3 text-cu-text">
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-cu-text">ClickUp Brain</span>
                            {streamingTurn.statusText ? (
                              <span
                                data-testid="brain-status-pill"
                                className="inline-flex items-center gap-1.5 rounded-full bg-cu-accent/12 px-2 py-0.5 text-[10px] font-medium text-cu-accent-text"
                              >
                                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-cu-accent" />
                                {streamingTurn.statusText}
                              </span>
                            ) : null}
                          </div>

                          {streamingTurn.errorText ? (
                            <div className="space-y-2 text-xs text-red-500">
                              <p>{streamingTurn.errorText}</p>
                              <button
                                type="button"
                                onClick={() => void sendChatMessage(streamingTurn.userText)}
                                className="inline-flex items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2.5 py-1 text-[11px] font-medium text-cu-text hover:bg-cu-hover"
                              >
                                <RefreshCw className="h-3 w-3" /> Retry message
                              </button>
                            </div>
                          ) : streamingTurn.assistantText ? (
                            <div>
                              <BrainMarkdown content={streamingTurn.assistantText} />
                              {busy ? (
                                <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-cu-accent align-middle" />
                              ) : null}
                              {streamingTurn.actionCards.map((card, cIdx) => (
                                <ActionCardView key={`stream-card-${cIdx}`} card={card} />
                              ))}
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 py-1 text-xs text-cu-text-secondary">
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cu-accent [animation-delay:-0.2s]" />
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cu-accent [animation-delay:-0.1s]" />
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cu-accent" />
                              <span className="ml-1 font-medium">
                                {streamingTurn.statusText || "ClickUp Brain is thinking…"}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  ) : null}

                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Workspace Sources Strip */}
            {citations.length > 0 ? (
              <div className="border-t border-cu-border bg-cu-page/50 px-4 py-2 text-[11px]">
                <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-cu-text-muted">Workspace Context:</span>
                  {citations.slice(0, 6).map((c) => (
                    <Link
                      key={`${c.type}-${c.id}`}
                      href={c.type === "task" ? `/t/${c.id}` : `/${workspaceId}/docs/${c.id}`}
                      className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-surface px-2 py-0.5 text-cu-text-secondary transition-colors hover:border-cu-accent hover:text-cu-accent-text"
                    >
                      <FileText className="h-3 w-3" />
                      <span>{c.title}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}

            {/* ClickUp Brain Composer Card */}
            <div className="border-t border-cu-border bg-cu-surface p-3 sm:p-4">
              <form
                className="mx-auto max-w-3xl rounded-2xl border border-cu-border bg-cu-page p-2.5 shadow-sm transition-colors focus-within:border-cu-accent"
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendChatMessage();
                }}
              >
                <textarea
                  rows={2}
                  data-testid="brain-chat-input"
                  className="max-h-40 min-h-[44px] w-full resize-none bg-transparent px-2 py-1 text-[13px] text-cu-text placeholder:text-cu-text-muted focus:outline-none"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendChatMessage();
                    }
                  }}
                  placeholder="Ask ClickUp Brain anything — or say 'Create a task…', 'Draw a whiteboard…', 'Remember that…'"
                  aria-label="Ask ClickUp Brain"
                  disabled={busy}
                />

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-cu-border/70 pt-2">
                  <div className="flex items-center gap-2 text-[11px] text-cu-text-muted">
                    <span className="hidden sm:inline">Enter to send · Shift+Enter for new line</span>
                  </div>

                  <div className="ml-auto flex items-center gap-2">
                    <div className="relative inline-flex items-center">
                      <Sparkles className="pointer-events-none absolute left-2.5 h-3 w-3 text-cu-accent-text" />
                      <select
                        data-testid="brain-model-select"
                        aria-label="AI Model"
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                        className="h-8 appearance-none rounded-lg border border-cu-border bg-cu-surface pl-7 pr-7 text-xs font-medium text-cu-text focus:border-cu-accent focus:outline-none"
                      >
                        {availableModels.map((modelId) => (
                          <option key={modelId} value={modelId}>
                            {modelId}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-cu-text-muted" />
                    </div>

                    <button
                      type="submit"
                      data-testid="brain-send-btn"
                      disabled={busy || creatingThread || !prompt.trim()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <SendHorizontal className="h-3.5 w-3.5" />
                      <span>{busy ? "Working…" : "Ask Brain"}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </section>

          {/* Right Toggleable Long-Term Brain Memory Panel */}
          {memoryDrawerOpen ? (
            <aside
              data-testid="brain-memory-panel"
              className="flex w-full shrink-0 flex-col border-t border-cu-border bg-cu-page/70 p-3.5 lg:w-72 lg:border-l lg:border-t-0"
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Brain className="h-4 w-4 text-cu-accent-text" />
                  <h3 className="text-xs font-semibold text-cu-text">Long-Term Brain Memory</h3>
                </div>
                <button
                  type="button"
                  aria-label="Close Brain Memory panel"
                  onClick={() => setMemoryDrawerOpen(false)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-cu-text-muted hover:bg-cu-hover hover:text-cu-text"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <form onSubmit={(e) => void handleAddMemory(e)} className="mb-3 space-y-2 rounded-xl border border-cu-border bg-cu-surface p-2.5">
                <textarea
                  rows={2}
                  data-testid="brain-memory-input"
                  value={newMemoryText}
                  onChange={(e) => setNewMemoryText(e.target.value)}
                  placeholder="Add a fact or preference Brain should always remember…"
                  aria-label="New Brain Memory"
                  className="w-full resize-none rounded-md border border-cu-border bg-cu-page p-2 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <select
                    aria-label="Memory scope"
                    value={newMemoryScope}
                    onChange={(e) => setNewMemoryScope(e.target.value as "user" | "workspace")}
                    className="h-7 rounded-md border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text focus:border-cu-accent focus:outline-none"
                  >
                    <option value="user">Personal Preference</option>
                    <option value="workspace">Workspace Fact</option>
                  </select>
                  <button
                    type="submit"
                    data-testid="brain-memory-save-btn"
                    disabled={!newMemoryText.trim()}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-cu-accent px-2.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-45"
                  >
                    <Plus className="h-3 w-3" /> Save
                  </button>
                </div>
              </form>

              <div className="flex-1 space-y-4 overflow-y-auto pr-0.5 text-xs">
                <div>
                  <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
                    Workspace Facts ({workspaceMemories.length})
                  </h4>
                  {workspaceMemories.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-cu-border p-2.5 text-[11px] text-cu-text-muted">
                      No workspace facts yet. Say &ldquo;Remember that our sprint starts Monday&rdquo;.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {workspaceMemories.map((mem) => (
                        <li
                          key={mem.id}
                          data-testid="brain-memory-item"
                          className="group flex items-start justify-between gap-2 rounded-lg border border-cu-border bg-cu-surface p-2.5"
                        >
                          <p className="min-w-0 flex-1 text-[11.5px] leading-snug text-cu-text">{mem.content}</p>
                          <button
                            type="button"
                            aria-label="Delete memory"
                            onClick={() => void handleDeleteMemory(mem.id)}
                            className="shrink-0 rounded p-1 text-cu-text-muted hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-cu-text-muted">
                    Personal Preferences ({userMemories.length})
                  </h4>
                  {userMemories.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-cu-border p-2.5 text-[11px] text-cu-text-muted">
                      No personal preferences saved yet.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {userMemories.map((mem) => (
                        <li
                          key={mem.id}
                          data-testid="brain-memory-item"
                          className="group flex items-start justify-between gap-2 rounded-lg border border-cu-border bg-cu-surface p-2.5"
                        >
                          <p className="min-w-0 flex-1 text-[11.5px] leading-snug text-cu-text">{mem.content}</p>
                          <button
                            type="button"
                            aria-label="Delete memory"
                            onClick={() => void handleDeleteMemory(mem.id)}
                            className="shrink-0 rounded p-1 text-cu-text-muted hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </aside>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: AI INBOX SUGGEST/APPROVE + UNDO AUDIT LOG */}
      {tab === "inbox" ? (
        <div className="space-y-4" data-testid="ai-inbox-panel">
          <div className="flex flex-wrap items-end gap-2 rounded-xl border border-cu-border bg-cu-surface p-4">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-cu-text-muted">Target Task</label>
              <select
                className={fieldClass}
                value={proposalTaskId}
                onChange={(e) => setProposalTaskId(e.target.value)}
                aria-label="Proposal target task"
              >
                <option value="">First workspace task</option>
                {(tasks.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({formatStatusLabel(t.status)})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-cu-text-muted">AI Action</label>
              <select
                className={fieldClass}
                value={proposalAction}
                onChange={(e) => {
                  const next = e.target.value as typeof proposalAction;
                  setProposalAction(next);
                  setProposalTargetVal(next === "update_task_status" ? "completed" : "urgent");
                }}
                aria-label="Proposal action"
              >
                <option value="update_task_status">Update Status</option>
                <option value="update_task_priority">Update Priority</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-cu-text-muted">New Value</label>
              <select
                className={fieldClass}
                value={proposalTargetVal}
                onChange={(e) => setProposalTargetVal(e.target.value)}
                aria-label="Proposal target value"
              >
                {proposalAction === "update_task_status" ? (
                  <>
                    <option value="todo">To do</option>
                    <option value="in_progress">In progress</option>
                    <option value="completed">Completed</option>
                  </>
                ) : (
                  <>
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="normal">Normal</option>
                    <option value="low">Low</option>
                  </>
                )}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-cu-text-muted">Mode</label>
              <select
                className={fieldClass}
                value={proposalMode}
                onChange={(e) => setProposalMode(e.target.value as "suggest" | "apply")}
                aria-label="Proposal mode"
              >
                <option value="suggest">Suggest (Require Approval)</option>
                <option value="apply">Apply Immediately (With Undo)</option>
              </select>
            </div>
            <PrimaryButton data-testid="create-ai-proposal-btn" onClick={() => void generateProposal()}>
              <span className="inline-flex items-center gap-1">
                <Plus className="h-3.5 w-3.5" /> Propose AI Action
              </span>
            </PrimaryButton>
          </div>

          <ul className="divide-y divide-cu-border rounded-xl border border-cu-border bg-cu-surface">
            {(proposals.data ?? []).map((prop) => (
              <li
                key={prop.id}
                data-testid="ai-proposal-row"
                data-proposal-status={prop.status}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-cu-text">{prop.summary}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        prop.status === "approved"
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : prop.status === "undone"
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            : prop.status === "rejected"
                              ? "bg-red-500/15 text-red-500"
                              : "bg-cu-accent/15 text-cu-accent-text"
                      }`}
                    >
                      {formatStatusLabel(prop.status)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-cu-text-muted">
                    {formatKeyValueSummary(prop.beforeState).length > 0 && (
                      <span className="rounded border border-cu-border bg-cu-page px-2 py-0.5">
                        Before:{" "}
                        {formatKeyValueSummary(prop.beforeState)
                          .map((kv) => `${kv.label} ${kv.value}`)
                          .join(" · ")}
                      </span>
                    )}
                    {formatKeyValueSummary(prop.afterState).length > 0 && (
                      <span className="rounded bg-cu-accent-soft px-2 py-0.5 text-cu-accent-text">
                        After:{" "}
                        {formatKeyValueSummary(prop.afterState)
                          .map((kv) => `${kv.label} ${kv.value}`)
                          .join(" · ")}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {prop.status === "pending" || prop.status === "undone" ? (
                    <button
                      type="button"
                      data-testid="approve-ai-proposal-btn"
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                      onClick={() =>
                        void approveAiProposalRpc(prop.id)
                          .then(() =>
                            Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["aiProposals", workspaceId] }),
                              queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
                            ])
                          )
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not approve proposal."))
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </button>
                  ) : null}
                  {prop.status === "pending" ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-md border border-red-500/30 px-2.5 py-1 text-xs text-red-500 hover:bg-red-500/10"
                      onClick={() =>
                        void rejectAiProposal(prop.id)
                          .then(() => queryClient.invalidateQueries({ queryKey: ["aiProposals", workspaceId] }))
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not reject proposal."))
                      }
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  ) : null}
                  {prop.status === "approved" ? (
                    <button
                      type="button"
                      data-testid="undo-ai-proposal-btn"
                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 hover:bg-amber-500/20 dark:text-amber-400"
                      onClick={() =>
                        void undoAiProposalRpc(prop.id)
                          .then(() =>
                            Promise.all([
                              queryClient.invalidateQueries({ queryKey: ["aiProposals", workspaceId] }),
                              queryClient.invalidateQueries({ queryKey: ["workspaceTasks", workspaceId] }),
                            ])
                          )
                          .catch((c) => setError(c instanceof Error ? c.message : "Could not undo proposal."))
                      }
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Undo
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
            {(proposals.data ?? []).length === 0 ? (
              <li className="p-6 text-center text-xs text-cu-text-muted">
                No AI action proposals yet. Propose an action above to review diffs, approve, and undo with full audit logging.
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {/* TAB 3: AI WRITER & AI FIELDS */}
      {tab === "writer" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="space-y-3 rounded-xl border border-cu-border bg-cu-surface p-4">
            <h2 className="text-xs font-semibold uppercase text-cu-text-muted">AI Writer ({selectedModel})</h2>
            <textarea
              className="min-h-[110px] w-full rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
              value={writerPrompt}
              onChange={(e) => setWriterPrompt(e.target.value)}
              placeholder="Draft a product spec, release announcement, or customer email…"
            />
            <PrimaryButton disabled={busy} onClick={() => void runWriterOrFields("writer")}>
              {busy ? "Generating…" : "Generate Draft"}
            </PrimaryButton>

            <div className="border-t border-cu-border pt-3">
              <h3 className="mb-2 text-xs font-semibold uppercase text-cu-text-muted">AI Fields (Task Summary & Risk)</h3>
              <div className="flex gap-2">
                <select
                  className={`${fieldClass} flex-1`}
                  value={writerTaskId}
                  onChange={(e) => setWriterTaskId(e.target.value)}
                  aria-label="Task for AI Fields"
                >
                  <option value="">Choose a task…</option>
                  {(tasks.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <PrimaryButton disabled={busy || !writerTaskId} onClick={() => void runWriterOrFields("fields")}>
                  Compute Fields
                </PrimaryButton>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-cu-border bg-cu-surface p-4">
            <h2 className="mb-2 text-xs font-semibold uppercase text-cu-text-muted">Generated Output</h2>
            <div className="min-h-[220px] rounded-lg border border-cu-border bg-cu-page p-3">
              {writerOutput ? (
                <BrainMarkdown content={writerOutput} />
              ) : (
                <p className="text-xs text-cu-text-muted">
                  Run AI Writer or AI Fields on the left to see generated output here.
                </p>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {/* TAB 4: RUNNABLE SKILLS */}
      {tab === "skills" ? (
        <div className="space-y-4">
          <form
            className="flex flex-wrap gap-2 rounded-xl border border-cu-border bg-cu-surface p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void createSkill(workspaceId, skillTitle, skillPrompt)
                .then(() => {
                  setSkillTitle("");
                  setSkillPrompt("");
                  return queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] });
                })
                .catch((c) => setError(c instanceof Error ? c.message : "Could not save skill."));
            }}
          >
            <input
              className={fieldClass}
              value={skillTitle}
              onChange={(e) => setSkillTitle(e.target.value)}
              placeholder="Skill title (e.g. Sprint Retro)"
              aria-label="Skill title"
              required
            />
            <input
              className={`${fieldClass} flex-1`}
              value={skillPrompt}
              onChange={(e) => setSkillPrompt(e.target.value)}
              placeholder="Reusable prompt instruction…"
              aria-label="Skill prompt"
              required
            />
            <PrimaryButton type="submit">Save skill</PrimaryButton>
          </form>

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {(skills.data ?? []).map((skill) => (
              <div key={skill.id} className="flex flex-col justify-between rounded-xl border border-cu-border bg-cu-surface p-4">
                <div>
                  <h3 className="text-sm font-semibold text-cu-text">{skill.title}</h3>
                  <p className="mt-1 text-xs text-cu-text-secondary">{skill.prompt}</p>
                </div>
                <button
                  type="button"
                  className="mt-3 inline-flex h-8 items-center justify-center gap-1 rounded-md bg-cu-accent text-xs font-medium text-white hover:opacity-90"
                  onClick={() => {
                    setTab("chat");
                    void sendChatMessage(skill.prompt);
                  }}
                >
                  <Play className="h-3.5 w-3.5" /> Run in Brain Chat
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </HubFrame>
  );
}
