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
  FileEdit,
  CalendarRange,
  ClipboardList,
  ChevronDown,
  Database,
} from "lucide-react";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import {
  addAiMessage,
  createAiChat,
  createSkill,
  listAiChats,
  listAiMessages,
  listSkills,
} from "@/lib/supabase/shell";
import { listWorkspaceTasks } from "@/lib/supabase/suite";
import {
  approveAiProposalRpc,
  createAiProposal,
  listAiProposals,
  rejectAiProposal,
  undoAiProposalRpc,
} from "@/lib/supabase/phase5";
import { HubFrame, PrimaryButton, fieldClass } from "../../_components/Suite/HubFrame";

type Citation = { type: "task" | "doc" | "space" | "list" | "dashboard" | "goal"; id: string; title: string; meta: string };

const BRAIN_MODEL_ID = "gemini-flash-3.5";

const SUGGESTED_PROMPTS = [
  {
    icon: ListTodo,
    title: "Summarize active tasks",
    subtitle: "Highlight priorities, open blockers & next actions",
    prompt: "Summarize my active workspace tasks, flag any urgent priorities or blockers, and recommend what to focus on first today.",
  },
  {
    icon: ClipboardList,
    title: "Write weekly update",
    subtitle: "Executive status note grounded on workspace work",
    prompt: "Write a concise weekly team status update grouped into Completed, In Progress, and Upcoming Risks based on my workspace.",
  },
  {
    icon: FileEdit,
    title: "Draft a project spec doc",
    subtitle: "Structured PRD with goals, milestones & owners",
    prompt: "Draft a clean product specification document with Overview, Goals, Scope, Milestones, and Open Questions.",
  },
  {
    icon: CalendarRange,
    title: "Plan next sprint",
    subtitle: "Break deliverables into sprint-ready milestones",
    prompt: "Help me plan our next 2-week sprint: organize open tasks into realistic goals, identify dependencies, and suggest a sprint checklist.",
  },
];

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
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

export default function AiHubPage() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"chat" | "inbox" | "writer" | "skills">("chat");
  const [selectedModel, setSelectedModel] = useState<typeof BRAIN_MODEL_ID>(BRAIN_MODEL_ID);
  const [selectedId, setSelectedId] = useState("");
  const [threadFilter, setThreadFilter] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [lastApiModel, setLastApiModel] = useState<string>("gemini-3.5-flash");
  const [isLiveConnected, setIsLiveConnected] = useState<boolean | null>(null);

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

  useEffect(() => {
    if (initialPromptParam && appliedPromptRef.current !== initialPromptParam) {
      appliedPromptRef.current = initialPromptParam;
      setPrompt(initialPromptParam);
    }
  }, [initialPromptParam]);

  const chats = useQuery({
    queryKey: ["aiChats", workspaceId],
    queryFn: () => listAiChats(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const activeId = selectedId || chats.data?.[0]?.id || "";
  const messages = useQuery({
    queryKey: ["aiMessages", activeId],
    queryFn: () => listAiMessages(activeId),
    enabled: Boolean(activeId),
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

  const filteredChats = useMemo(() => {
    const q = threadFilter.trim().toLowerCase();
    const list = chats.data ?? [];
    if (!q) return list;
    return list.filter((c) => c.title.toLowerCase().includes(q));
  }, [chats.data, threadFilter]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.data?.length, busy]);

  const sendChatMessage = async (textOverride?: string) => {
    const clean = (textOverride ?? prompt).trim();
    if (!clean || busy) return;
    setError("");
    setBusy(true);
    try {
      const priorHistory = (messages.data ?? []).slice(-12).map((m) => ({
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: m.body,
      }));
      const chatId = activeId || (await createAiChat(workspaceId, clean.slice(0, 60)));
      if (!activeId) setSelectedId(chatId);
      await addAiMessage(chatId, "user", clean);
      setPrompt("");
      await queryClient.invalidateQueries({ queryKey: ["aiMessages", chatId] });

      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: clean,
          model: selectedModel,
          workspaceId,
          mode: "chat",
          history: priorHistory,
        }),
      });
      const payload = (await res.json()) as {
        reply?: string;
        error?: string;
        citations?: Citation[];
        apiModel?: string;
        connected?: boolean;
      };
      if (!res.ok) throw new Error(payload.error || "ClickUp Brain request failed.");
      if (Array.isArray(payload.citations)) setCitations(payload.citations);
      if (payload.apiModel) setLastApiModel(payload.apiModel);
      if (typeof payload.connected === "boolean") setIsLiveConnected(payload.connected);

      await addAiMessage(chatId, "assistant", payload.reply || "No reply.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["aiChats", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["aiMessages", chatId] }),
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send message.");
    } finally {
      setBusy(false);
    }
  };

  const handleRetryLast = () => {
    const list = messages.data ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].role === "user") {
        void sendChatMessage(list[i].body);
        return;
      }
    }
  };

  const handleNewChat = async () => {
    setError("");
    try {
      const id = await createAiChat(workspaceId, "New Brain Chat");
      setSelectedId(id);
      setCitations([]);
      await queryClient.invalidateQueries({ queryKey: ["aiChats", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create a new chat.");
    }
  };

  const runWriterOrFields = async (mode: "writer" | "fields") => {
    setError("");
    setBusy(true);
    try {
      const targetTask = (tasks.data ?? []).find((t) => t.id === writerTaskId);
      const message =
        mode === "fields" && targetTask
          ? `Generate AI Fields (Executive Summary, Risk Level, Next Action) for task "${targetTask.name}" (status: ${targetTask.status}, priority: ${targetTask.priority || "none"}).`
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
          ? `Move "${task.name}" status from ${task.status} → ${proposalTargetVal}`
          : `Set "${task.name}" priority from ${task.priority || "none"} → ${proposalTargetVal}`;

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

  const currentMessages = messages.data ?? [];

  return (
    <HubFrame
      title="ClickUp Brain"
      subtitle="Workspace-aware AI assistant with live citations, AI Inbox proposals, Writer & Skills."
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
      {/* TAB 1: PIXEL-PARITY CLICKUP BRAIN CHAT */}
      {tab === "chat" ? (
        <div
          data-testid="brain-chat-workspace"
          className="flex min-h-[calc(100vh-200px)] flex-col overflow-hidden rounded-2xl border border-cu-border bg-cu-surface shadow-sm lg:flex-row"
        >
          {/* Left Thread History Rail */}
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
                  onClick={() => void handleNewChat()}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-border bg-cu-surface px-2 text-[11px] font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text"
                >
                  <Plus className="h-3 w-3" /> New Chat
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
                {filteredChats.length === 0 ? (
                  <li className="rounded-md px-2 py-3 text-center text-[11px] text-cu-text-muted">
                    No threads yet. Ask Brain below to start one.
                  </li>
                ) : (
                  filteredChats.map((chat) => (
                    <li key={chat.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(chat.id)}
                        className={`flex w-full items-center gap-2 truncate rounded-lg px-2.5 py-2 text-left transition-colors ${
                          chat.id === activeId
                            ? "bg-cu-accent/12 font-semibold text-cu-accent-text"
                            : "text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                        }`}
                      >
                        <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        <span className="truncate">{chat.title}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </aside>
          ) : null}

          {/* Main Brain Conversation Canvas */}
          <section className="flex min-w-0 flex-1 flex-col bg-cu-surface">
            {/* Compact Canvas Subheader */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cu-border px-4 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSidebarOpen((v) => !v)}
                  aria-label="Toggle Brain threads sidebar"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                </button>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-cu-text">
                    {(chats.data ?? []).find((c) => c.id === activeId)?.title || "ClickUp Brain Chat"}
                  </span>
                  <span className="rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] font-medium text-cu-text-muted">
                    {selectedModel}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-cu-text-muted">
                <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5">
                  <Database className="h-3 w-3 text-cu-accent-text" />
                  {(tasks.data ?? []).length} workspace tasks in context
                </span>
                {isLiveConnected === true ? (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-600 dark:text-emerald-400">
                    Live ({lastApiModel})
                  </span>
                ) : null}
              </div>
            </div>

            {/* Scrollable Messages or Welcome State */}
            <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
              {currentMessages.length === 0 && !busy ? (
                <div className="mx-auto flex max-w-2xl flex-col items-center py-6 text-center">
                  <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-indigo-500 text-white shadow-md">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <h2 className="text-lg font-semibold tracking-tight text-cu-text">
                    Hi, how can ClickUp Brain help today?
                  </h2>
                  <p className="mt-1 max-w-md text-xs text-cu-text-secondary">
                    Ask anything about your tasks, docs, sprints, or projects. Powered by your dedicated Gemini Python agent with workspace context.
                  </p>

                  <div className="mt-6 grid w-full gap-2.5 text-left sm:grid-cols-2">
                    {SUGGESTED_PROMPTS.map((item) => {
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
                              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-semibold text-cu-text">ClickUp Brain</span>
                                <span className="rounded bg-cu-surface px-1.5 py-0.5 font-mono text-[10px] text-cu-text-muted">
                                  {selectedModel}
                                </span>
                              </div>
                              <BrainMarkdown content={msg.body} />
                              <div className="mt-2.5 flex items-center gap-1.5 border-t border-cu-border/70 pt-2">
                                <button
                                  type="button"
                                  aria-label="Copy response"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(msg.body);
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
                            <div className="whitespace-pre-wrap text-[13px] leading-relaxed">{msg.body}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {busy ? (
                    <div className="flex items-start gap-3" data-testid="brain-thinking-indicator">
                      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-500 via-violet-500 to-indigo-500 text-white shadow-sm">
                        <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                      </span>
                      <div className="rounded-2xl border border-cu-border bg-cu-page px-4 py-3 text-xs text-cu-text-secondary">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cu-accent [animation-delay:-0.2s]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cu-accent [animation-delay:-0.1s]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cu-accent" />
                          <span className="ml-1 font-medium">ClickUp Brain ({selectedModel}) is thinking…</span>
                        </span>
                      </div>
                    </div>
                  ) : null}

                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Workspace RAG Citations Strip */}
            {citations.length > 0 ? (
              <div className="border-t border-cu-border bg-cu-page/50 px-4 py-2 text-[11px]">
                <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-cu-text-muted">Workspace Sources:</span>
                  {citations.map((c, idx) => (
                    <Link
                      key={`${c.type}-${c.id}`}
                      href={c.type === "task" ? `/t/${c.id}` : `/${workspaceId}/docs/${c.id}`}
                      className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-surface px-2 py-0.5 text-cu-text-secondary transition-colors hover:border-cu-accent hover:text-cu-accent-text"
                    >
                      <FileText className="h-3 w-3" /> [{idx + 1}] {c.title}
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}

            {/* ClickUp Brain Composer Card (with Lower-Right Model Selector Dropdown) */}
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
                  placeholder="Ask ClickUp Brain anything about your tasks, docs, or sprints…"
                  aria-label="Ask ClickUp Brain"
                  disabled={busy}
                />

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-cu-border/70 pt-2">
                  <div className="flex items-center gap-2 text-[11px] text-cu-text-muted">
                    <span className="hidden sm:inline">Enter to send · Shift+Enter for new line</span>
                  </div>

                  {/* Lower-Right Corner Controls: Model Dropdown (ONLY gemini-flash-3.5) + Send */}
                  <div className="ml-auto flex items-center gap-2">
                    <div className="relative inline-flex items-center">
                      <Sparkles className="pointer-events-none absolute left-2.5 h-3 w-3 text-cu-accent-text" />
                      <select
                        data-testid="brain-model-select"
                        aria-label="AI Model"
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value as typeof BRAIN_MODEL_ID)}
                        className="h-8 appearance-none rounded-lg border border-cu-border bg-cu-surface pl-7 pr-7 text-xs font-medium text-cu-text focus:border-cu-accent focus:outline-none"
                      >
                        <option value="gemini-flash-3.5">gemini-flash-3.5</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-cu-text-muted" />
                    </div>

                    <button
                      type="submit"
                      data-testid="brain-send-btn"
                      disabled={busy || !prompt.trim()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <SendHorizontal className="h-3.5 w-3.5" />
                      <span>{busy ? "Thinking…" : "Ask Brain"}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </section>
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
                    {t.name} ({t.status})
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
                      {prop.status}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-cu-text-muted">
                    <span>Before: {JSON.stringify(prop.beforeState)}</span>
                    <span>After: {JSON.stringify(prop.afterState)}</span>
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
