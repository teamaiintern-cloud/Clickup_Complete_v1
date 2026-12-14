"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bug,
  Check,
  CheckSquare,
  ClipboardList,
  Copy,
  ExternalLink,
  FilePlus2,
  FileText,
  LayoutGrid,
  List as ListIcon,
  Mail,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  Wand2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { useCurrentAuthUser } from "@/hooks/useCurrentAuthUser";
import { createClient } from "@/lib/supabase/client";
import { createDoc, listDocs } from "@/lib/supabase/docs";
import {
  createSkill,
  deleteSkill,
  listSkills,
  recordSkillRun,
  toggleSkillActive,
  updateSkill,
  type SkillRecord,
} from "@/lib/supabase/shell";
import { CuDialog } from "@/components/ui/CuDialog";
import { HubFrame } from "@/features/suite/HubFrame";
import {
  SKILL_ACCENTS,
  SKILL_CATEGORIES,
  SKILL_ICONS,
  STARTER_SKILLS,
  extractActionableTasksFromOutput,
  interpolateSkillPrompt,
  type SkillCategory,
} from "@/features/skills/starterSkills";
import { formatEntityTitle, formatStatusLabel } from "@/lib/formatLabels";
import { streamBrainChat, type StreamActionCard } from "@/lib/ai/streamClient";
import { invalidateWorkspaceActionCaches } from "@/lib/ai/cacheInvalidation";

type UnifiedSkill = {
  id: string;
  isBuiltIn: boolean;
  title: string;
  description: string;
  category: string;
  agentName?: string;
  runMode?: "chat" | "skill";
  icon: string;
  accentColor: string;
  triggerCommand: string;
  outputFormat: string;
  prompt: string;
  isActive: boolean;
  usageCount: number;
  lastRunAt: string | null;
  inputPlaceholder?: string;
};

function renderSkillIcon(iconName: string, className = "h-4 w-4") {
  switch (iconName) {
    case "zap":
      return <Zap className={className} />;
    case "clipboard":
      return <ClipboardList className={className} />;
    case "bug":
      return <Bug className={className} />;
    case "target":
      return <Target className={className} />;
    case "file-text":
      return <FileText className={className} />;
    case "mail":
      return <Mail className={className} />;
    case "shield":
      return <ShieldAlert className={className} />;
    default:
      return <Sparkles className={className} />;
  }
}

/**
 * Clean Markdown renderer that formats headings, bold/italic, inline code,
 * and ordered/unordered lists without leaving ugly raw syntax in the UI.
 */
function FormattedSkillOutput({ text }: { text: string }) {
  const cleanLine = (line: string) =>
    line.replace(/\s*\[\d+\]/g, "").replace(/\s{2,}/g, " ");

  const renderInline = (line: string) => {
    const tokens = cleanLine(line).split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
        return (
          <strong key={i} className="font-semibold text-cu-text">
            {tok.slice(2, -2)}
          </strong>
        );
      }
      if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
        return (
          <code
            key={i}
            className="rounded bg-cu-surface px-1 py-0.5 font-mono text-[11px] text-cu-accent-text border border-cu-border"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
        return (
          <em key={i} className="italic text-cu-text-muted">
            {tok.slice(1, -1)}
          </em>
        );
      }
      return <React.Fragment key={i}>{tok}</React.Fragment>;
    });
  };

  const lines = text.split(/\r?\n/);
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-cu-text">
      {lines.map((raw, idx) => {
        const trimmed = raw.trim();
        if (!trimmed) return <div key={idx} className="h-1.5" />;
        if (/^[-*_]{3,}$/.test(trimmed)) {
          return <hr key={idx} className="my-2 border-cu-border" />;
        }
        if (trimmed.startsWith("### ")) {
          return (
            <h4 key={idx} className="pt-2 text-xs font-semibold text-cu-text">
              {renderInline(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
          const content = trimmed.replace(/^#+\s+/, "");
          return (
            <h3 key={idx} className="pt-1 text-sm font-bold text-cu-text">
              {renderInline(content)}
            </h3>
          );
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cu-accent" />
              <span className="flex-1">{renderInline(trimmed.replace(/^[-*•]\s+/, ""))}</span>
            </div>
          );
        }
        const numMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-cu-accent-soft text-[10px] font-bold text-cu-accent-text">
                {numMatch[1]}
              </span>
              <span className="flex-1">{renderInline(numMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(trimmed)}</p>;
      })}
    </div>
  );
}

const VARIABLE_CHIPS = [
  { label: "Workspace Name", token: "{{workspace_name}}" },
  { label: "Selected Tasks", token: "{{selected_tasks}}" },
  { label: "Today's Date", token: "{{date}}" },
] as const;

export default function SkillsHub() {
  const params = useParams();
  const queryClient = useQueryClient();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const { userId } = useCurrentAuthUser();

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<SkillCategory>("All Skills");
  const [layoutMode, setLayoutMode] = useState<"grid" | "list">("grid");
  const [error, setError] = useState("");

  // Builder Modal State
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formCategory, setFormCategory] = useState("Custom Skills");
  const [formIcon, setFormIcon] = useState<string>("sparkles");
  const [formColor, setFormColor] = useState<string>("#7b68ee");
  const [formTrigger, setFormTrigger] = useState("");
  const [formFormat, setFormFormat] = useState("Structured Markdown");
  const [formPrompt, setFormPrompt] = useState("");
  const [formActive, setFormActive] = useState(true);
  const [savingSkill, setSavingSkill] = useState(false);

  // Skill Studio Runner State
  const [activeSkill, setActiveSkill] = useState<UnifiedSkill | null>(null);
  const [studioNotes, setStudioNotes] = useState("");
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [selectedDocId, setSelectedDocId] = useState("");
  const [targetListId, setTargetListId] = useState("");
  const [running, setRunning] = useState(false);
  const [runStatus, setRunStatus] = useState("");
  const [runOutput, setRunOutput] = useState("");
  const [runAgentUsed, setRunAgentUsed] = useState("");
  const [runActionCards, setRunActionCards] = useState<StreamActionCard[]>([]);
  const [runConnected, setRunConnected] = useState<boolean | null>(null);
  const [savedDocId, setSavedDocId] = useState<string | null>(null);
  const [creatingFromOutput, setCreatingFromOutput] = useState(false);

  const modelConfigQuery = useQuery({
    queryKey: ["brainModelConfig"],
    queryFn: async () => {
      const res = await fetch("/api/ai/chat");
      if (!res.ok) return { model: "gemini-3.5-flash-lite" };
      return (await res.json()) as { model?: string };
    },
    staleTime: 60_000,
  });
  const activeBrainModel = modelConfigQuery.data?.model || "gemini-3.5-flash-lite";

  const customSkillsQuery = useQuery({
    queryKey: ["skills", workspaceId],
    queryFn: () => listSkills(workspaceId),
    enabled: Boolean(workspaceId),
  });

  // Live workspace context for Skill Studio (tasks, lists, docs)
  const workspaceContextQuery = useQuery({
    queryKey: ["skillStudioContext", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const [{ data: spaces }, docs] = await Promise.all([
        supabase
          .from("spaces")
          .select("id, name")
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null),
        listDocs(workspaceId).catch(() => []),
      ]);
      const spaceMap = new Map((spaces ?? []).map((s) => [String(s.id), String(s.name ?? "Space")]));
      const spaceIds = Array.from(spaceMap.keys());
      let lists: Array<{ id: string; name: string; spaceName: string }> = [];
      let tasks: Array<{ id: string; taskName: string; status: string; priority: string; listName: string }> = [];

      if (spaceIds.length > 0) {
        const { data: listRows } = await supabase
          .from("lists")
          .select("id, name, space_id, is_personal")
          .in("space_id", spaceIds)
          .is("deleted_at", null);
        lists = (listRows ?? [])
          .filter((l) => !l.is_personal)
          .map((l) => ({
            id: String(l.id),
            name: String(l.name ?? "List"),
            spaceName: spaceMap.get(String(l.space_id)) ?? "Space",
          }));
        const listNameById = new Map(lists.map((l) => [l.id, l.name]));
        const listIds = lists.map((l) => l.id);
        if (listIds.length > 0) {
          const { data: taskRows } = await supabase
            .from("tasks")
            .select("id, task_name, status, priority, list_id")
            .in("list_id", listIds)
            .is("deleted_at", null)
            .is("archived_at", null)
            .order("updated_at", { ascending: false })
            .limit(24);
          tasks = (taskRows ?? []).map((t) => ({
            id: String(t.id),
            taskName: formatEntityTitle(String(t.task_name ?? ""), "Untitled Task"),
            status: String(t.status ?? "todo"),
            priority: String(t.priority ?? ""),
            listName: listNameById.get(String(t.list_id)) ?? "List",
          }));
        }
      }
      return { lists, tasks, docs };
    },
    enabled: Boolean(workspaceId),
  });

  const unifiedSkills = useMemo<UnifiedSkill[]>(() => {
    const custom: UnifiedSkill[] = (customSkillsQuery.data ?? []).map((s: SkillRecord) => ({
      id: s.id,
      isBuiltIn: false,
      title: s.title,
      description: s.description || "Custom reusable ClickUp Brain skill.",
      category: s.category || "Custom Skills",
      icon: s.icon || "sparkles",
      accentColor: s.accentColor || "#7b68ee",
      triggerCommand: s.triggerCommand || "",
      outputFormat: s.outputFormat || "Structured Markdown",
      prompt: s.prompt,
      isActive: s.isActive,
      usageCount: s.usageCount,
      lastRunAt: s.lastRunAt,
    }));

    const starters: UnifiedSkill[] = STARTER_SKILLS.map((s) => ({
      id: s.id,
      isBuiltIn: true,
      title: s.title,
      description: s.description,
      category: s.category,
      agentName: s.agentName,
      runMode: s.runMode,
      icon: s.icon,
      accentColor: s.accentColor,
      triggerCommand: s.triggerCommand,
      outputFormat: s.outputFormat,
      prompt: s.prompt,
      isActive: true,
      usageCount: 0,
      lastRunAt: null,
      inputPlaceholder: s.inputPlaceholder,
    }));

    return [...custom, ...starters];
  }, [customSkillsQuery.data]);

  const filteredSkills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedSkills.filter((skill) => {
      if (category === "Custom Skills" && skill.isBuiltIn) return false;
      if (category !== "All Skills" && category !== "Custom Skills" && skill.category !== category) {
        return false;
      }
      if (!q) return true;
      return `${skill.title} ${skill.description} ${skill.triggerCommand} ${skill.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [unifiedSkills, category, search]);

  const openCreateModal = (template?: UnifiedSkill) => {
    setEditingSkillId(null);
    setFormTitle(template ? `${template.title} (Copy)` : "");
    setFormDesc(template ? template.description : "");
    setFormCategory(template ? template.category : "Custom Skills");
    setFormIcon(template ? template.icon : "sparkles");
    setFormColor(template ? template.accentColor : "#7b68ee");
    setFormTrigger(template?.triggerCommand ? `${template.triggerCommand}-custom` : "");
    setFormFormat(template?.outputFormat || "Structured Markdown");
    setFormPrompt(
      template?.prompt ||
        "Summarize the active tasks in {{workspace_name}} for {{date}} using {{selected_tasks}} and list clear next steps."
    );
    setFormActive(true);
    setBuilderOpen(true);
  };

  const openEditModal = (skill: UnifiedSkill) => {
    setEditingSkillId(skill.id);
    setFormTitle(skill.title);
    setFormDesc(skill.description);
    setFormCategory(skill.category);
    setFormIcon(skill.icon);
    setFormColor(skill.accentColor);
    setFormTrigger(skill.triggerCommand);
    setFormFormat(skill.outputFormat);
    setFormPrompt(skill.prompt);
    setFormActive(skill.isActive);
    setBuilderOpen(true);
  };

  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formPrompt.trim()) return;
    setSavingSkill(true);
    setError("");
    try {
      const meta = {
        description: formDesc,
        category: formCategory,
        icon: formIcon,
        accentColor: formColor,
        triggerCommand: formTrigger
          ? formTrigger.startsWith("/")
            ? formTrigger
            : `/${formTrigger}`
          : "",
        outputFormat: formFormat,
        isActive: formActive,
      };
      if (editingSkillId) {
        await updateSkill(editingSkillId, formTitle, formPrompt, meta);
        toast.success(`Updated "${formTitle.trim()}"`);
      } else {
        await createSkill(workspaceId, formTitle, formPrompt, meta);
        toast.success(`Created skill "${formTitle.trim()}"`);
      }
      setBuilderOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save skill.");
    } finally {
      setSavingSkill(false);
    }
  };

  const openStudio = (skill: UnifiedSkill) => {
    setActiveSkill(skill);
    setStudioNotes("");
    setSelectedTaskIds([]);
    setSelectedDocId("");
    setRunStatus("");
    setRunOutput("");
    setRunAgentUsed("");
    setRunActionCards([]);
    setRunConnected(null);
    setSavedDocId(null);
    setTargetListId(workspaceContextQuery.data?.lists[0]?.id ?? "");
  };

  const handleRunSkill = async () => {
    if (!activeSkill) return;
    setRunning(true);
    setError("");
    setSavedDocId(null);
    setRunOutput("");
    setRunActionCards([]);
    setRunStatus("Starting ClickUp Brain agent...");
    setRunAgentUsed(activeSkill.agentName || "Brain Assistant");
    try {
      const ctxTasks = workspaceContextQuery.data?.tasks ?? [];
      const chosenTasks =
        selectedTaskIds.length > 0
          ? ctxTasks.filter((t) => selectedTaskIds.includes(t.id))
          : ctxTasks.slice(0, 8);
      const selectedTasksSummary =
        chosenTasks.length > 0
          ? chosenTasks
              .map((t) => `${t.taskName} (${formatStatusLabel(t.status)})`)
              .join(", ")
          : "current active workspace tasks";

      const chosenDoc = (workspaceContextQuery.data?.docs ?? []).find(
        (d) => d.id === selectedDocId
      );

      const hasNotesPlaceholder = /\{\{\s*notes\s*\}\}/i.test(activeSkill.prompt);
      const interpolated = interpolateSkillPrompt(activeSkill.prompt, {
        workspaceName: workspace?.name || "Workspace",
        selectedTasksSummary,
        date: new Date().toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
        notes: studioNotes.trim() || activeSkill.title,
      });

      const fullMessage = [
        interpolated,
        chosenDoc ? `Reference Doc: ${chosenDoc.title}` : "",
        !hasNotesPlaceholder && studioNotes.trim() ? `Additional Context:\n${studioNotes.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const done = await streamBrainChat(
        {
          message: fullMessage,
          workspaceId,
          mode: activeSkill.runMode || "skill",
          skillTitle: activeSkill.title,
          selectedTaskIds: selectedTaskIds.length > 0 ? selectedTaskIds : undefined,
        },
        {
          onStatus: (text) => setRunStatus(text),
          onToken: (chunk) => {
            setRunStatus("");
            setRunOutput((prev) => prev + chunk);
          },
          onAction: (card) => {
            setRunActionCards((prev) => [...prev, card]);
            void invalidateWorkspaceActionCaches(queryClient, workspaceId, [card]);
          },
        }
      );

      if (done.reply) setRunOutput(done.reply);
      if (done.agentUsed) setRunAgentUsed(done.agentUsed);
      const skillCards =
        Array.isArray(done.actionCards) && done.actionCards.length > 0 ? done.actionCards : [];
      if (skillCards.length > 0) {
        setRunActionCards(skillCards);
        await invalidateWorkspaceActionCaches(queryClient, workspaceId, skillCards);
      }
      setRunConnected(Boolean(done.connected));

      if (!activeSkill.isBuiltIn) {
        await recordSkillRun(activeSkill.id, activeSkill.usageCount).catch(() => {});
        await queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not run skill.");
    } finally {
      setRunStatus("");
      setRunning(false);
    }
  };

  const handleSaveOutputAsDoc = async () => {
    if (!runOutput || !activeSkill || !workspaceId) return;
    setCreatingFromOutput(true);
    try {
      const title = `${activeSkill.title} — ${new Date().toLocaleDateString()}`;
      const doc = await createDoc(workspaceId, title, "doc");
      const supabase = createClient();
      await supabase
        .from("doc_pages")
        .update({ body_text: runOutput, title: activeSkill.title })
        .eq("doc_id", doc.id);
      setSavedDocId(doc.id);
      toast.success(`Saved "${title}" to ClickUp Docs`);
      await queryClient.invalidateQueries({ queryKey: ["docs", workspaceId] });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not save as Doc.");
    } finally {
      setCreatingFromOutput(false);
    }
  };

  const handleCreateTasksFromOutput = async () => {
    if (!runOutput || !userId) return;
    const listId = targetListId || workspaceContextQuery.data?.lists[0]?.id;
    if (!listId) {
      toast.error("Create a List in a Space first so tasks can be added.");
      return;
    }
    const items = extractActionableTasksFromOutput(runOutput);
    if (items.length === 0) {
      toast.error("No bulleted action items found to turn into tasks.");
      return;
    }
    setCreatingFromOutput(true);
    try {
      const supabase = createClient();
      const { error: insErr } = await supabase.from("tasks").insert(
        items.map((name) => ({
          list_id: listId,
          creator_id: userId,
          task_name: name,
          status: "todo",
          priority: "normal",
        }))
      );
      if (insErr) throw new Error(insErr.message);
      toast.success(`Created ${items.length} task(s) in your workspace`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["myWork", workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ["allWorkspaceTasksRollup"] }),
      ]);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not create tasks.");
    } finally {
      setCreatingFromOutput(false);
    }
  };

  const customCount = (customSkillsQuery.data ?? []).length;

  return (
    <HubFrame
      title="Skills"
      subtitle="Reusable ClickUp Brain AI workflows powered by TypeScript LangGraph & Gemini."
      error={error || (customSkillsQuery.error instanceof Error ? customSkillsQuery.error.message : "")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-cu-border bg-cu-page px-2.5 py-1 text-[11px] font-medium text-cu-text-secondary">
            <Sparkles className="h-3 w-3 text-cu-accent-text" />
            {STARTER_SKILLS.length} Built-in · {customCount} Custom
          </span>
          <button
            type="button"
            data-testid="create-skill-btn"
            onClick={() => openCreateModal()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white shadow-cu-1 hover:bg-cu-accent-hover transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Skill
          </button>
        </div>
      }
    >
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Search, Category Filter Pills & View Switcher */}
        <div className="flex flex-col gap-3 rounded-2xl border border-cu-border bg-cu-surface/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cu-text-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search skills by name, category, or /command..."
                aria-label="Search skills"
                className="h-8 w-full rounded-lg border border-cu-border bg-cu-page pl-8 pr-3 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
            </div>
            <div className="inline-flex items-center gap-1 rounded-lg border border-cu-border bg-cu-page p-0.5">
              <button
                type="button"
                aria-label="Grid view"
                onClick={() => setLayoutMode("grid")}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium ${
                  layoutMode === "grid"
                    ? "bg-cu-accent-soft text-cu-accent-text"
                    : "text-cu-text-secondary hover:text-cu-text"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Grid
              </button>
              <button
                type="button"
                aria-label="List view"
                onClick={() => setLayoutMode("list")}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium ${
                  layoutMode === "list"
                    ? "bg-cu-accent-soft text-cu-accent-text"
                    : "text-cu-text-secondary hover:text-cu-text"
                }`}
              >
                <ListIcon className="h-3.5 w-3.5" />
                List
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {SKILL_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  category === cat
                    ? "bg-cu-accent text-white"
                    : "border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Skills Catalog */}
        {filteredSkills.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cu-border bg-cu-surface/40 px-6 py-12 text-center">
            <Wand2 className="mb-3 h-7 w-7 text-cu-accent-text" />
            <p className="text-sm font-semibold text-cu-text">No matching skills</p>
            <p className="mt-1 text-xs text-cu-text-muted">
              Try a different search filter or create your own reusable ClickUp Brain skill.
            </p>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white hover:bg-cu-accent-hover"
            >
              <Plus className="h-3.5 w-3.5" /> Create Skill
            </button>
          </div>
        ) : (
          <div
            className={
              layoutMode === "grid"
                ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                : "space-y-2.5"
            }
          >
            {filteredSkills.map((skill) => (
              <div
                key={skill.id}
                data-testid="skill-item"
                className={`group flex flex-col justify-between rounded-2xl border border-cu-border bg-cu-page p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-cu-accent/60 hover:shadow-[0_6px_18px_rgba(15,23,42,0.06)] dark:shadow-none transition-all ${
                  !skill.isActive ? "opacity-65" : ""
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                        style={{ backgroundColor: skill.accentColor }}
                      >
                        {renderSkillIcon(skill.icon, "h-4 w-4")}
                      </span>
                      <div className="min-w-0">
                        <span className="inline-flex items-center rounded-full bg-cu-surface px-2 py-0.5 text-[10px] font-semibold text-cu-text-secondary border border-cu-border">
                          {skill.category}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {skill.triggerCommand && (
                        <span className="rounded-md bg-cu-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cu-accent-text">
                          {skill.triggerCommand}
                        </span>
                      )}
                      {!skill.isBuiltIn && (
                        <button
                          type="button"
                          title={skill.isActive ? "Disable skill" : "Enable skill"}
                          onClick={() =>
                            void toggleSkillActive(skill.id, !skill.isActive).then(() =>
                              queryClient.invalidateQueries({ queryKey: ["skills", workspaceId] })
                            )
                          }
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            skill.isActive
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "bg-cu-surface text-cu-text-muted"
                          }`}
                        >
                          {skill.isActive ? "Active" : "Paused"}
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 className="mt-3 text-sm font-semibold text-cu-text">{skill.title}</h3>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-cu-text-secondary">
                    {skill.description}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-cu-border/70 pt-3">
                  <div className="text-[11px] text-cu-text-muted">
                    {skill.isBuiltIn ? (
                      <span>Starter Template</span>
                    ) : (
                      <span>
                        {skill.usageCount} run{skill.usageCount === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="skill-run-btn"
                      onClick={() => openStudio(skill)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover transition-colors"
                    >
                      <Play className="h-3 w-3" />
                      Run Skill
                    </button>
                    <button
                      type="button"
                      title="Duplicate as custom skill"
                      aria-label={`Duplicate ${skill.title}`}
                      onClick={() => openCreateModal(skill)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-cu-border text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {!skill.isBuiltIn && (
                      <>
                        <button
                          type="button"
                          title="Edit skill"
                          aria-label={`Edit ${skill.title}`}
                          onClick={() => openEditModal(skill)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-cu-border text-cu-text-secondary hover:bg-cu-hover hover:text-cu-text"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete skill"
                          aria-label={`Delete ${skill.title}`}
                          onClick={() =>
                            void deleteSkill(skill.id).then(() => {
                              toast.success(`Deleted "${skill.title}"`);
                              return queryClient.invalidateQueries({
                                queryKey: ["skills", workspaceId],
                              });
                            })
                          }
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-cu-border text-cu-text-muted hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Skill Studio Runner Modal */}
      <CuDialog
        open={Boolean(activeSkill)}
        onOpenChange={(open) => {
          if (!open) setActiveSkill(null);
        }}
        title={activeSkill?.title || "Skill Studio"}
        description={activeSkill?.description}
        contentClassName="max-w-4xl"
      >
        {activeSkill && (
          <div
            data-testid="skill-studio-modal"
            className="grid max-h-[78vh] grid-cols-1 divide-y divide-cu-border overflow-y-auto md:grid-cols-2 md:divide-x md:divide-y-0"
          >
            {/* Left: Inputs & Workspace Context */}
            <div className="space-y-4 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold uppercase tracking-wider text-[11px] text-cu-text-muted">
                  Workspace Context
                </span>
                <span
                  data-testid="skills-active-model-badge"
                  className="rounded-full bg-cu-accent-soft px-2 py-0.5 text-[10px] font-semibold text-cu-accent-text"
                >
                  LangGraph · {activeBrainModel}
                </span>
              </div>

              {/* Task Context Picker */}
              <div>
                <p className="mb-1.5 font-medium text-cu-text">
                  Select Tasks ({selectedTaskIds.length === 0 ? "Auto: Recent Workspace Tasks" : `${selectedTaskIds.length} selected`})
                </p>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-cu-border bg-cu-surface/50 p-2 custom-scrollbar">
                  {(workspaceContextQuery.data?.tasks ?? []).length === 0 ? (
                    <p className="py-2 text-center text-[11px] text-cu-text-muted">
                      No workspace tasks found yet.
                    </p>
                  ) : (
                    (workspaceContextQuery.data?.tasks ?? []).map((t) => {
                      const checked = selectedTaskIds.includes(t.id);
                      return (
                        <label
                          key={t.id}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-cu-hover"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedTaskIds((prev) =>
                                  checked ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                                )
                              }
                              className="accent-cu-accent"
                            />
                            <span className="truncate font-medium text-cu-text">{t.taskName}</span>
                          </span>
                          <span className="shrink-0 text-[10px] text-cu-text-muted">
                            {formatStatusLabel(t.status)}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Optional Doc Picker */}
              {(workspaceContextQuery.data?.docs ?? []).length > 0 && (
                <label className="block space-y-1">
                  <span className="font-medium text-cu-text">Reference ClickUp Doc (Optional)</span>
                  <select
                    value={selectedDocId}
                    onChange={(e) => setSelectedDocId(e.target.value)}
                    className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
                  >
                    <option value="">None</option>
                    {(workspaceContextQuery.data?.docs ?? []).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Additional Input Notes */}
              <label className="block space-y-1">
                <span className="font-medium text-cu-text">Additional Notes or Focus</span>
                <textarea
                  value={studioNotes}
                  onChange={(e) => setStudioNotes(e.target.value)}
                  rows={4}
                  placeholder={
                    activeSkill.inputPlaceholder ||
                    "Add meeting notes, specific goals, or context for this skill run..."
                  }
                  className="w-full rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
                />
              </label>

              <button
                type="button"
                data-testid="skill-studio-run-submit"
                disabled={running}
                onClick={() => void handleRunSkill()}
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-cu-accent text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {running ? "Running via ClickUp Brain..." : `Run ${activeSkill.title}`}
              </button>
            </div>

            {/* Right: Output Preview & Workspace Actions */}
            <div className="flex flex-col justify-between bg-cu-surface/35 p-4 text-xs">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold uppercase tracking-wider text-[11px] text-cu-text-muted">
                      Skill Output
                    </span>
                    {runAgentUsed ? (
                      <span className="rounded-full bg-cu-accent/12 px-2 py-0.5 text-[10px] font-medium text-cu-accent-text">
                        {runAgentUsed}
                      </span>
                    ) : null}
                  </div>
                  {runStatus ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-cu-accent/12 px-2 py-0.5 text-[10px] font-medium text-cu-accent-text">
                      <span className="h-1.5 w-1.5 animate-ping rounded-full bg-cu-accent" />
                      {runStatus}
                    </span>
                  ) : runConnected !== null ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        runConnected
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {runConnected ? "Live Gemini Mode" : "Local Grounded Mode"}
                    </span>
                  ) : null}
                </div>

                {!runOutput && runActionCards.length === 0 ? (
                  <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-cu-border bg-cu-page/60 p-6 text-center">
                    <Sparkles className={`mb-2 h-6 w-6 text-cu-accent-text ${running ? "animate-pulse" : ""}`} />
                    <p className="font-semibold text-cu-text">
                      {running ? runStatus || "Running ClickUp Brain agent..." : "Ready to run"}
                    </p>
                    <p className="mt-1 max-w-xs text-[11px] text-cu-text-muted">
                      Select any workspace tasks or enter a goal on the left, then run the skill to stream results and create real ClickUp artifacts.
                    </p>
                  </div>
                ) : (
                  <div
                    data-testid="skill-studio-output"
                    className="max-h-[340px] space-y-3 overflow-y-auto rounded-xl border border-cu-border bg-cu-page p-4 custom-scrollbar"
                  >
                    {runOutput ? <FormattedSkillOutput text={runOutput} /> : null}
                    {running ? (
                      <span className="inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-cu-accent align-middle" />
                    ) : null}
                    {runActionCards.map((card, idx) => (
                      <div
                        key={`skill-card-${idx}`}
                        data-testid="skill-action-card"
                        className="rounded-xl border border-cu-border bg-cu-surface p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-cu-text">{card.title}</div>
                            {card.subtitle ? (
                              <div className="text-[11px] text-cu-text-muted">{card.subtitle}</div>
                            ) : null}
                          </div>
                          {card.href ? (
                            <Link
                              href={card.href}
                              data-testid="skill-action-open"
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-cu-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                            >
                              Open in Workspace <ExternalLink className="h-3 w-3" />
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {runOutput && (
                <div className="mt-4 space-y-2 border-t border-cu-border pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(runOutput);
                        toast.success("Copied skill output");
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text hover:bg-cu-hover"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy Result
                    </button>
                    <button
                      type="button"
                      disabled={creatingFromOutput}
                      onClick={() => void handleSaveOutputAsDoc()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text disabled:opacity-50"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      Save as ClickUp Doc
                    </button>
                    <button
                      type="button"
                      disabled={creatingFromOutput}
                      onClick={() => void handleCreateTasksFromOutput()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cu-accent px-2.5 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      Create Tasks
                    </button>
                  </div>
                  {savedDocId && (
                    <Link
                      href={`/${workspaceId}/docs`}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-cu-accent-text hover:underline"
                    >
                      <Check className="h-3 w-3" /> Saved! Open in ClickUp Docs
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </CuDialog>

      {/* Custom Skill Builder Modal */}
      <CuDialog
        open={builderOpen}
        onOpenChange={setBuilderOpen}
        title={editingSkillId ? "Edit Custom Skill" : "Create Custom Skill"}
        description="Build a reusable AI prompt skill executed by your ClickUp Brain LangGraph agent."
        contentClassName="max-w-xl"
      >
        <form onSubmit={handleSaveSkill} className="space-y-3.5 p-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium text-cu-text">Skill Name</span>
              <input
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g. Weekly Release Digest"
                className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-cu-text">Trigger Command</span>
              <input
                value={formTrigger}
                onChange={(e) => setFormTrigger(e.target.value)}
                placeholder="/release-digest"
                className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 font-mono text-xs text-cu-text focus:border-cu-accent focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-medium text-cu-text">Description</span>
            <input
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Explain what this skill generates and when teammates should run it."
              className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium text-cu-text">Category</span>
              <select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              >
                {SKILL_CATEGORIES.filter((c) => c !== "All Skills").map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-cu-text">Output Format</span>
              <select
                value={formFormat}
                onChange={(e) => setFormFormat(e.target.value)}
                className="h-8 w-full rounded-lg border border-cu-border bg-cu-page px-2 text-xs text-cu-text"
              >
                <option value="Structured Markdown">Structured Markdown</option>
                <option value="Action Checklist">Action Checklist</option>
                <option value="Executive Brief">Executive Brief</option>
                <option value="SOP Document">SOP Document</option>
              </select>
            </label>
          </div>

          {/* Icon & Accent Color Picker */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cu-border bg-cu-surface/50 p-3">
            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-cu-text-muted">Icon</span>
              <div className="flex items-center gap-1">
                {SKILL_ICONS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    aria-label={`Select icon ${ic}`}
                    onClick={() => setFormIcon(ic)}
                    className={`flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                      formIcon === ic
                        ? "border-cu-accent bg-cu-accent-soft text-cu-accent-text"
                        : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                    }`}
                  >
                    {renderSkillIcon(ic, "h-3.5 w-3.5")}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-cu-text-muted">Accent</span>
              <div className="flex items-center gap-1.5">
                {SKILL_ACCENTS.map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={swatch.name}
                    aria-label={`Accent ${swatch.name}`}
                    onClick={() => setFormColor(swatch.hex)}
                    className={`h-6 w-6 rounded-full transition-transform ${
                      formColor === swatch.hex ? "scale-110 ring-2 ring-cu-accent ring-offset-2 ring-offset-cu-page" : ""
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Prompt Instructions + Variable Chips */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-cu-text">Prompt Instructions</span>
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] text-cu-text-muted">Insert variable:</span>
                {VARIABLE_CHIPS.map((chip) => (
                  <button
                    key={chip.token}
                    type="button"
                    onClick={() =>
                      setFormPrompt((prev) => `${prev}${prev.endsWith(" ") || !prev ? "" : " "}${chip.token}`)
                    }
                    className="rounded-md border border-cu-border bg-cu-surface px-1.5 py-0.5 text-[10px] font-medium text-cu-accent-text hover:bg-cu-accent-soft"
                  >
                    + {chip.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              required
              rows={4}
              value={formPrompt}
              onChange={(e) => setFormPrompt(e.target.value)}
              placeholder="Write instructions for ClickUp Brain..."
              className="w-full rounded-lg border border-cu-border bg-cu-page p-2.5 text-xs text-cu-text focus:border-cu-accent focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-cu-border bg-cu-surface/50 px-3 py-2">
            <span className="font-medium text-cu-text">Skill Active</span>
            <input
              type="checkbox"
              checked={formActive}
              onChange={(e) => setFormActive(e.target.checked)}
              className="h-4 w-4 accent-cu-accent"
            />
          </label>

          <div className="flex justify-end gap-2 border-t border-cu-border pt-3">
            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              className="h-8 rounded-lg border border-cu-border px-3 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSkill}
              className="h-8 rounded-lg bg-cu-accent px-4 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
            >
              {savingSkill ? "Saving..." : editingSkillId ? "Update Skill" : "Save Skill"}
            </button>
          </div>
        </form>
      </CuDialog>
    </HubFrame>
  );
}
