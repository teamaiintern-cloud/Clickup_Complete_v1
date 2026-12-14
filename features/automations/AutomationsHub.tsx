"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  ExternalLink,
  FlaskConical,
  FolderKanban,
  History,
  Layers,
  Lock,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  XCircle,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useWorkspacePermissions } from "@/hooks/useWorkspacePermissions";
import { createClient } from "@/lib/supabase/client";
import { listWorkspaceProfiles } from "@/lib/supabase/data";
import {
  type AutomationActionV2,
  type AutomationConditionField,
  type AutomationConditionOperator,
  type AutomationConditionRule,
  type AutomationScopeType,
  type AutomationTemplateV2,
  type AutomationTriggerKind,
  type AutomationV2,
  deleteAutomationV2,
  listAutomationRunsV2,
  listAutomationTemplatesV2,
  listAutomationsV2,
  saveAutomationV2,
  testRunAutomationV2,
  toggleAutomationV2,
} from "@/lib/supabase/phase5";
import {
  TRIGGER_CATALOG,
  describeAutomationRule,
  formatActionHuman,
  simulateAutomationDryRun,
  type EvaluatableTask,
} from "@/lib/automations/engine";
import { CuDialog } from "@/components/ui/CuDialog";
import { EmptyCreate, HubFrame, PrimaryButton, fieldClass } from "@/features/suite/HubFrame";
import {
  formatActionLabel,
  formatEntityTitle,
  formatFieldLabel,
  formatKeyValueSummary,
  formatOperatorLabel,
  formatPriorityLabel,
  formatStatusLabel,
} from "@/lib/formatLabels";
import { formatMinutesLabel } from "@/lib/dateHelpers";

const BUILTIN_TEMPLATES: AutomationTemplateV2[] = [
  {
    id: "tpl-escalate-in-progress",
    slug: "escalate-in-progress",
    name: "Elevate priority when work enters In Progress",
    category: "Status Changes",
    description: "Automatically raise priority to High and leave a kickoff note when a task moves to In Progress.",
    triggerKind: "status_changed",
    conditions: {
      combinator: "AND",
      triggerTo: "in_progress",
      rules: [{ field: "status", operator: "eq", value: "in_progress" }],
    },
    actions: [
      { type: "set_priority", priority: "high" },
      { type: "comment", body: "Started work on {{task_name}} — priority elevated for active sprint tracking." },
    ],
  },
  {
    id: "tpl-completed-wrap",
    slug: "completed-wrap",
    name: "Document completion on Done tasks",
    category: "Status Changes",
    description: "Append a clean completion audit comment and remove the In Review tag when a task completes.",
    triggerKind: "status_changed",
    conditions: {
      combinator: "AND",
      triggerTo: "completed",
      rules: [{ field: "status", operator: "eq", value: "completed" }],
    },
    actions: [
      { type: "remove_tag", tag: "Needs Review" },
      { type: "comment", body: "{{task_name}} marked Completed and ready for release notes." },
    ],
  },
  {
    id: "tpl-urgent-triage",
    slug: "urgent-triage",
    name: "Escalate Urgent tasks with +2d SLA",
    category: "Priority & Tags",
    description: "Tag Urgent tasks as Escalated, set a 2-day turnaround due date, and post a triage alert.",
    triggerKind: "priority_changed",
    conditions: {
      combinator: "AND",
      triggerTo: "urgent",
      rules: [{ field: "priority", operator: "eq", value: "urgent" }],
    },
    actions: [
      { type: "add_tag", tag: "Escalated" },
      { type: "set_due_date", due_date: "+2d" },
      { type: "comment", body: "{{task_name}} marked Urgent — 48-hour SLA assigned." },
    ],
  },
  {
    id: "tpl-bug-auto-triage",
    slug: "bug-auto-triage",
    name: "Auto-triage newly reported bugs",
    category: "Priority & Tags",
    description: "When a new task title mentions 'bug', raise priority to High, tag Bug, and add a QA subtask.",
    triggerKind: "task_created",
    conditions: {
      combinator: "AND",
      rules: [{ field: "task_name", operator: "contains", value: "bug" }],
    },
    actions: [
      { type: "set_priority", priority: "high" },
      { type: "add_tag", tag: "Bug" },
      { type: "create_subtask", name: "Reproduce and verify fix" },
    ],
  },
  {
    id: "tpl-tag-blocker-escalate",
    slug: "tag-blocker-escalate",
    name: "Raise priority when Blocker tag is added",
    category: "Priority & Tags",
    description: "Automatically set Priority to Urgent and log a blocker review note whenever a task is tagged Blocked.",
    triggerKind: "tag_added",
    conditions: {
      combinator: "AND",
      rules: [{ field: "tag", operator: "contains", value: "block" }],
    },
    actions: [
      { type: "set_priority", priority: "urgent" },
      { type: "comment", body: "Blocker flagged on {{task_name}} — needs unblocking review." },
    ],
  },
  {
    id: "tpl-due-date-estimate",
    slug: "due-date-estimate",
    name: "Default 2h estimate on scheduled tasks",
    category: "Due Dates & Estimates",
    description: "When a due date is added to a task without an estimate, assign a default 2-hour planning estimate.",
    triggerKind: "due_date_changed",
    conditions: {
      combinator: "AND",
      rules: [
        { field: "due_date", operator: "is_set", value: "" },
        { field: "time_estimate_minutes", operator: "is_empty", value: "" },
      ],
    },
    actions: [{ type: "set_estimate", minutes: 120 }],
  },
  {
    id: "tpl-large-estimate-review",
    slug: "large-estimate-review",
    name: "Tag oversized tasks (> 4h) for breakdown",
    category: "Due Dates & Estimates",
    description: "When a task estimate exceeds 4 hours, tag Needs Breakdown and create a scoping subtask.",
    triggerKind: "estimate_changed",
    conditions: {
      combinator: "AND",
      rules: [{ field: "time_estimate_minutes", operator: "gt", value: "240" }],
    },
    actions: [
      { type: "add_tag", tag: "Needs Breakdown" },
      { type: "create_subtask", name: "Split scope into smaller deliverables" },
    ],
  },
  {
    id: "tpl-assignee-handoff",
    slug: "assignee-handoff",
    name: "Post handoff checklist on assignee change",
    category: "Assignees & Handoff",
    description: "Leave a clear handoff note and move status to In Progress when an owner is assigned.",
    triggerKind: "assignee_changed",
    conditions: {
      combinator: "AND",
      rules: [{ field: "assignee", operator: "is_set", value: "" }],
    },
    actions: [
      { type: "set_status", status: "in_progress" },
      { type: "comment", body: "Ownership updated on {{task_name}} — please confirm due date and milestones." },
    ],
  },
  {
    id: "tpl-moved-list-reset",
    slug: "moved-list-reset",
    name: "Log transition note when task moves lists",
    category: "Assignees & Handoff",
    description: "Add an audit trail comment and set a +1w review due date when a task transfers between lists.",
    triggerKind: "task_moved",
    conditions: { combinator: "AND", rules: [] },
    actions: [
      { type: "set_due_date", due_date: "+1w" },
      { type: "comment", body: "{{task_name}} transferred to new list with 1-week review target." },
    ],
  },
  {
    id: "tpl-comment-reopen",
    slug: "comment-reopen",
    name: "Track active discussion on new comments",
    category: "Comments & Notifications",
    description: "Tag tasks as Active Discussion whenever a new comment arrives on open work.",
    triggerKind: "comment_added",
    conditions: {
      combinator: "AND",
      rules: [{ field: "status", operator: "neq", value: "completed" }],
    },
    actions: [{ type: "add_tag", tag: "Active Discussion" }],
  },
  {
    id: "tpl-subtasks-autocomplete",
    slug: "subtasks-autocomplete",
    name: "Complete parent task when all subtasks finish",
    category: "Sprint & Subtasks",
    description: "Automatically mark the parent task Completed and log a QA summary once every subtask is done.",
    triggerKind: "subtasks_completed",
    conditions: { combinator: "AND", rules: [] },
    actions: [
      { type: "set_status", status: "completed" },
      { type: "comment", body: "All subtasks finished — {{task_name}} automatically marked Completed." },
    ],
  },
  {
    id: "tpl-new-task-kickoff",
    slug: "new-task-kickoff",
    name: "Standardize newly created sprint tasks",
    category: "Sprint & Subtasks",
    description: "Give every new task Normal priority, a +3d target due date, and a Needs Triage tag.",
    triggerKind: "task_created",
    conditions: { combinator: "AND", rules: [] },
    actions: [
      { type: "set_priority", priority: "normal" },
      { type: "set_due_date", due_date: "+3d" },
      { type: "add_tag", tag: "Needs Triage" },
    ],
  },
];

const COMMENT_VAR_CHIPS: Array<{ label: string; token: string }> = [
  { label: "Task Name", token: "{{task_name}}" },
  { label: "Status", token: "{{status}}" },
  { label: "Priority", token: "{{priority}}" },
  { label: "Due Date", token: "{{due_date}}" },
  { label: "Estimate", token: "{{estimate}}" },
];

const TRIGGER_CATEGORIES = Array.from(new Set(TRIGGER_CATALOG.map((t) => t.category)));

function triggerLabelOf(kind: AutomationTriggerKind): string {
  return TRIGGER_CATALOG.find((t) => t.kind === kind)?.label ?? formatActionLabel(kind);
}

function formatConditionPill(
  rule: AutomationConditionRule,
  lookups: { peopleById: Map<string, string>; listsById: Map<string, string> }
): string {
  const field = formatFieldLabel(rule.field);
  const op =
    rule.operator === "is_set"
      ? "is set"
      : rule.operator === "is_empty"
        ? "is empty"
        : formatOperatorLabel(rule.operator);
  if (rule.operator === "is_set" || rule.operator === "is_empty") {
    return `${field} ${op}`;
  }
  const val =
    rule.field === "status"
      ? formatStatusLabel(rule.value)
      : rule.field === "priority"
        ? formatPriorityLabel(rule.value)
        : rule.field === "list_id"
          ? lookups.listsById.get(rule.value) ?? "Selected List"
          : rule.field === "assignee"
            ? lookups.peopleById.get(rule.value) ?? "Team Member"
            : rule.field === "time_estimate_minutes"
              ? formatMinutesLabel(Number(rule.value))
              : rule.value;
  return `${field} ${op} ${val}`;
}

export default function AutomationsHub() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const permissions = useWorkspacePermissions(workspaceId);
  const canManageAutomations = permissions.can("automations.manage");
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"rules" | "templates" | "history">("rules");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused">("all");
  const [scopeFilter, setScopeFilter] = useState<"all" | AutomationScopeType>("all");
  const [triggerFilter, setTriggerFilter] = useState<string>("all");
  const [templateCategory, setTemplateCategory] = useState("All");
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Connected Visual Flow Builder State
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [scopeType, setScopeType] = useState<AutomationScopeType>("workspace");
  const [scopeId, setScopeId] = useState<string>("");
  const [triggerKind, setTriggerKind] = useState<AutomationTriggerKind>("status_changed");
  const [triggerFrom, setTriggerFrom] = useState<string>("");
  const [triggerTo, setTriggerTo] = useState<string>("");
  const [combinator, setCombinator] = useState<"AND" | "OR">("AND");
  const [rules, setRules] = useState<AutomationConditionRule[]>([
    { field: "status", operator: "eq", value: "in_progress" },
  ]);
  const [actions, setActions] = useState<AutomationActionV2[]>([
    { type: "comment", body: "Status changed on {{task_name}} — automation executed." },
  ]);

  // Dry-Run & Live Test Run Modal State
  const [testRule, setTestRule] = useState<AutomationV2 | null>(null);
  const [testTaskId, setTestTaskId] = useState("");
  const [runningTest, setRunningTest] = useState(false);
  const [lastExecutedTaskId, setLastExecutedTaskId] = useState<string | null>(null);

  const automations = useQuery({
    queryKey: ["automationsV2", workspaceId],
    queryFn: () => listAutomationsV2(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const people = useQuery({
    queryKey: ["autoPeople", workspaceId],
    queryFn: () => listWorkspaceProfiles(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const templates = useQuery({
    queryKey: ["automationTemplatesV2"],
    queryFn: () => listAutomationTemplatesV2(),
  });

  // Workspace spaces, folders, lists, and tasks (with metadata for Dry-Run Evaluation!)
  const hierarchyQuery = useQuery({
    queryKey: ["autoHierarchyAndTasks", workspaceId],
    queryFn: async () => {
      const supabase = createClient();
      const { data: spaces } = await supabase
        .from("spaces")
        .select("id, name")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null);
      const spaceList = (spaces ?? []).map((s) => ({
        id: String(s.id),
        name: String(s.name ?? "Space"),
      }));
      const spaceIds = spaceList.map((s) => s.id);
      let folderList: Array<{ id: string; name: string; spaceId: string }> = [];
      let listList: Array<{ id: string; name: string; spaceId: string; folderId: string | null }> = [];
      let taskList: EvaluatableTask[] = [];

      if (spaceIds.length > 0) {
        const [{ data: folders }, { data: lists }] = await Promise.all([
          supabase
            .from("folders")
            .select("id, name, space_id")
            .in("space_id", spaceIds)
            .is("deleted_at", null),
          supabase
            .from("lists")
            .select("id, name, space_id, folder_id, is_personal")
            .in("space_id", spaceIds)
            .is("deleted_at", null),
        ]);
        folderList = (folders ?? []).map((f) => ({
          id: String(f.id),
          name: String(f.name ?? "Folder"),
          spaceId: String(f.space_id ?? ""),
        }));
        listList = (lists ?? [])
          .filter((l) => !l.is_personal)
          .map((l) => ({
            id: String(l.id),
            name: String(l.name ?? "List"),
            spaceId: String(l.space_id ?? ""),
            folderId: l.folder_id ? String(l.folder_id) : null,
          }));

        const listByIdLocal = new Map(listList.map((l) => [l.id, l]));
        const listIds = listList.map((l) => l.id);
        if (listIds.length > 0) {
          const { data: tasks } = await supabase
            .from("tasks")
            .select("id, task_name, status, priority, list_id, due_date, start_date, time_estimate_minutes")
            .in("list_id", listIds)
            .is("deleted_at", null)
            .is("archived_at", null)
            .order("updated_at", { ascending: false })
            .limit(60);

          const taskIds = (tasks ?? []).map((t) => String(t.id));
          const assigneesByTask = new Map<string, string[]>();
          const tagsByTask = new Map<string, string[]>();
          if (taskIds.length > 0) {
            const [{ data: taRows }, { data: ttRows }] = await Promise.all([
              supabase.from("task_assignees").select("task_id, user_id").in("task_id", taskIds),
              supabase.from("task_tags").select("task_id, tags(name)").in("task_id", taskIds),
            ]);
            for (const r of taRows ?? []) {
              const tid = String(r.task_id);
              assigneesByTask.set(tid, [...(assigneesByTask.get(tid) ?? []), String(r.user_id)]);
            }
            for (const r of ttRows ?? []) {
              const tid = String(r.task_id);
              const tagObj = Array.isArray(r.tags) ? r.tags[0] : (r.tags as { name?: string } | null);
              if (tagObj?.name) {
                tagsByTask.set(tid, [...(tagsByTask.get(tid) ?? []), String(tagObj.name)]);
              }
            }
          }

          taskList = (tasks ?? []).map((t) => {
            const lid = String(t.list_id);
            const listMeta = listByIdLocal.get(lid);
            const tid = String(t.id);
            return {
              id: tid,
              taskName: formatEntityTitle(t.task_name as string, "Untitled Task"),
              status: String(t.status ?? "todo"),
              priority: String(t.priority ?? ""),
              listId: lid,
              spaceId: listMeta?.spaceId ?? null,
              folderId: listMeta?.folderId ?? null,
              dueDate: t.due_date ? String(t.due_date) : null,
              startDate: t.start_date ? String(t.start_date) : null,
              timeEstimateMinutes:
                typeof t.time_estimate_minutes === "number" ? t.time_estimate_minutes : null,
              assigneeIds: assigneesByTask.get(tid) ?? [],
              tags: tagsByTask.get(tid) ?? [],
            };
          });
        }
      }
      return { spaces: spaceList, folders: folderList, lists: listList, tasks: taskList };
    },
    enabled: Boolean(workspaceId),
  });

  const automationIds = useMemo(() => (automations.data ?? []).map((a) => a.id), [automations.data]);
  const runs = useQuery({
    queryKey: ["automationRunsV2", workspaceId, automationIds.join(",")],
    queryFn: () => listAutomationRunsV2(automationIds),
    enabled: automationIds.length > 0,
  });

  const peopleById = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of people.data ?? []) {
      m.set(p.id, p.signUpFullName || p.signUpEmail || "Team Member");
    }
    return m;
  }, [people.data]);

  const listsById = useMemo(
    () => new Map((hierarchyQuery.data?.lists ?? []).map((l) => [l.id, l.name])),
    [hierarchyQuery.data?.lists]
  );

  const scopeLabelOf = (type: AutomationScopeType, id: string | null) => {
    if (type === "workspace" || !id) return "Entire Workspace";
    if (type === "space") {
      return `Space · ${hierarchyQuery.data?.spaces.find((s) => s.id === id)?.name ?? "Space"}`;
    }
    if (type === "folder") {
      return `Folder · ${hierarchyQuery.data?.folders.find((f) => f.id === id)?.name ?? "Folder"}`;
    }
    return `List · ${listsById.get(id) ?? "List"}`;
  };

  const currentScopeName = useMemo(() => {
    if (scopeType === "workspace" || !scopeId) return "";
    if (scopeType === "space") return hierarchyQuery.data?.spaces.find((s) => s.id === scopeId)?.name ?? "";
    if (scopeType === "folder") return hierarchyQuery.data?.folders.find((f) => f.id === scopeId)?.name ?? "";
    return listsById.get(scopeId) ?? "";
  }, [scopeType, scopeId, hierarchyQuery.data, listsById]);

  const taskNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of hierarchyQuery.data?.tasks ?? []) {
      m.set(t.id, t.taskName);
    }
    return m;
  }, [hierarchyQuery.data?.tasks]);

  const runStatsByAutomation = useMemo(() => {
    const map = new Map<string, { count: number; lastAt: string }>();
    for (const r of runs.data ?? []) {
      const prev = map.get(r.automationId);
      if (!prev) {
        map.set(r.automationId, { count: 1, lastAt: r.createdAt });
      } else {
        prev.count += 1;
      }
    }
    return map;
  }, [runs.data]);

  // KPI Metrics Strip calculations
  const kpiStats = useMemo(() => {
    const allRules = automations.data ?? [];
    const activeCount = allRules.filter((a) => a.enabled).length;
    const cutoff = Date.now() - 30 * 86_400_000;
    const recentRuns = (runs.data ?? []).filter(
      (r) => !r.createdAt || new Date(r.createdAt).getTime() >= cutoff
    );
    const totalRuns30d = recentRuns.length;
    const succeeded = recentRuns.filter((r) => r.status === "succeeded").length;
    const successRate = totalRuns30d > 0 ? Math.round((succeeded / totalRuns30d) * 100) : 100;

    let mostActiveName = "None yet";
    let mostActiveCount = 0;
    for (const a of allRules) {
      const cnt = runStatsByAutomation.get(a.id)?.count ?? 0;
      if (cnt > mostActiveCount) {
        mostActiveCount = cnt;
        mostActiveName = a.name;
      }
    }
    return { activeCount, totalRules: allRules.length, totalRuns30d, successRate, mostActiveName, mostActiveCount };
  }, [automations.data, runs.data, runStatsByAutomation]);

  const allTemplates = useMemo(() => {
    const dbList = templates.data ?? [];
    const seen = new Set(dbList.map((t) => t.slug));
    return [...dbList, ...BUILTIN_TEMPLATES.filter((b) => !seen.has(b.slug))];
  }, [templates.data]);

  const templateCategories = useMemo(() => {
    const cats = Array.from(new Set(allTemplates.map((t) => t.category)));
    return ["All", ...cats];
  }, [allTemplates]);

  const filteredTemplates = useMemo(() => {
    if (templateCategory === "All") return allTemplates;
    return allTemplates.filter((t) => t.category === templateCategory);
  }, [allTemplates, templateCategory]);

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (automations.data ?? []).filter((a) => {
      if (statusFilter === "active" && !a.enabled) return false;
      if (statusFilter === "paused" && a.enabled) return false;
      if (scopeFilter !== "all" && a.scopeType !== scopeFilter) return false;
      if (triggerFilter !== "all" && a.triggerKind !== triggerFilter) return false;
      if (q && !a.name.toLowerCase().includes(q) && !triggerLabelOf(a.triggerKind).toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [automations.data, search, statusFilter, scopeFilter, triggerFilter]);

  const liveRulePreview = useMemo(
    () =>
      describeAutomationRule({
        triggerKind,
        scopeType,
        scopeName: currentScopeName,
        conditions: {
          combinator,
          rules,
          ...(triggerFrom ? { triggerFrom } : {}),
          ...(triggerTo ? { triggerTo } : {}),
        },
        actions,
        peopleById,
        listsById,
      }),
    [triggerKind, scopeType, currentScopeName, combinator, rules, triggerFrom, triggerTo, actions, peopleById, listsById]
  );

  const selectedTestTask = useMemo(
    () => (hierarchyQuery.data?.tasks ?? []).find((t) => t.id === testTaskId) ?? null,
    [hierarchyQuery.data?.tasks, testTaskId]
  );

  const dryRunPreview = useMemo(() => {
    if (!testRule || !selectedTestTask) return null;
    return simulateAutomationDryRun(
      {
        scopeType: testRule.scopeType,
        scopeId: testRule.scopeId,
        conditions: testRule.conditions,
        actions: testRule.actions,
      },
      selectedTestTask,
      { peopleById, listsById }
    );
  }, [testRule, selectedTestTask, peopleById, listsById]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["automationsV2", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["automationRunsV2", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["autoHierarchyAndTasks", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
    ]);
  };

  const resetBuilder = () => {
    setEditingId(undefined);
    setName("");
    setScopeType("workspace");
    setScopeId("");
    setTriggerKind("status_changed");
    setTriggerFrom("");
    setTriggerTo("");
    setCombinator("AND");
    setRules([{ field: "status", operator: "eq", value: "in_progress" }]);
    setActions([{ type: "comment", body: "Status changed on {{task_name}} — automation executed." }]);
  };

  const saveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId) return;
    setError("");
    setNotice("");
    const finalName = name.trim() || "Untitled Automation";
    try {
      await saveAutomationV2({
        id: editingId,
        workspaceId,
        name: finalName,
        enabled: true,
        triggerKind,
        scopeType,
        scopeId: scopeType === "workspace" ? null : scopeId || null,
        conditions: {
          combinator,
          rules,
          ...(triggerFrom ? { triggerFrom } : {}),
          ...(triggerTo ? { triggerTo } : {}),
        },
        actions,
      });
      toast.success(editingId ? `Updated "${finalName}".` : `Saved automation "${finalName}".`);
      setNotice(editingId ? `Updated "${finalName}".` : `Saved automation "${finalName}".`);
      resetBuilder();
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save automation.");
    }
  };

  const loadIntoBuilder = (tpl: {
    id?: string;
    name: string;
    triggerKind: AutomationTriggerKind;
    scopeType?: AutomationScopeType;
    scopeId?: string | null;
    conditions: AutomationV2["conditions"];
    actions: AutomationActionV2[];
  }) => {
    setEditingId(tpl.id);
    setName(tpl.name);
    setScopeType(tpl.scopeType ?? "workspace");
    setScopeId(tpl.scopeId ?? "");
    setTriggerKind(tpl.triggerKind);
    setTriggerFrom(tpl.conditions.triggerFrom ?? "");
    setTriggerTo(tpl.conditions.triggerTo ?? "");
    setCombinator(tpl.conditions.combinator);
    setRules(tpl.conditions.rules.length > 0 ? tpl.conditions.rules : []);
    setActions(tpl.actions.length > 0 ? tpl.actions : [{ type: "comment", body: "Automation triggered." }]);
    setTab("rules");
    setNotice(tpl.id ? `Editing "${tpl.name}".` : `Template "${tpl.name}" loaded — customize and save.`);
  };

  const moveAction = (idx: number, dir: -1 | 1) => {
    setActions((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleRunTest = async () => {
    if (!testRule || !testTaskId || !workspaceId) return;
    const task = (hierarchyQuery.data?.tasks ?? []).find((t) => t.id === testTaskId);
    if (!task) return;
    setRunningTest(true);
    setError("");
    try {
      const res = await testRunAutomationV2({
        automation: testRule,
        taskId: task.id,
        taskName: task.taskName,
        workspaceId,
      });
      const summary =
        res.executed.length > 0
          ? res.executed.map((item) => formatActionLabel(item.split(":")[0])).join(", ")
          : "No actions configured";
      toast.success(`Executed "${testRule.name}" on "${task.taskName}" (${summary}).`);
      setLastExecutedTaskId(task.id);
      setNotice(`Live run succeeded on "${task.taskName}". Logged in Activity Log.`);
      await refresh();
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "Could not execute test run.";
      setError(msg);
      toast.error(msg);
    } finally {
      setRunningTest(false);
    }
  };

  const scopeTargets =
    scopeType === "space"
      ? hierarchyQuery.data?.spaces ?? []
      : scopeType === "folder"
        ? hierarchyQuery.data?.folders ?? []
        : scopeType === "list"
          ? hierarchyQuery.data?.lists ?? []
          : [];

  return (
    <HubFrame
      title="Automations"
      subtitle="Build connected When → If → Then workflows that fire automatically across your workspace"
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="auto-tab-rules"
            onClick={() => setTab("rules")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
              tab === "rules"
                ? "bg-cu-accent text-white shadow-cu-1"
                : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Manage ({(automations.data ?? []).length})
          </button>
          <button
            type="button"
            data-testid="auto-tab-templates"
            onClick={() => setTab("templates")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
              tab === "templates"
                ? "bg-cu-accent text-white shadow-cu-1"
                : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Templates ({allTemplates.length})
          </button>
          <button
            type="button"
            data-testid="auto-tab-history"
            onClick={() => setTab("history")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
              tab === "history"
                ? "bg-cu-accent text-white shadow-cu-1"
                : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Activity Log ({(runs.data ?? []).length})
          </button>
        </div>
      }
    >
      {/* KPI Metrics Strip */}
      <div
        data-testid="automations-kpi-strip"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-cu-text-muted">
            <span>Active Automations</span>
            <Zap className="h-3.5 w-3.5 text-cu-accent" />
          </div>
          <p className="mt-1 text-xl font-bold text-cu-text">
            {kpiStats.activeCount}
            <span className="ml-1 text-xs font-normal text-cu-text-muted">
              / {kpiStats.totalRules}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-cu-text-muted">
            <span>Total Runs (30d)</span>
            <Activity className="h-3.5 w-3.5 text-sky-500" />
          </div>
          <p className="mt-1 text-xl font-bold text-cu-text">{kpiStats.totalRuns30d}</p>
        </div>
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-cu-text-muted">
            <span>Success Rate</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <p className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {kpiStats.successRate}%
          </p>
        </div>
        <div className="rounded-xl border border-cu-border bg-cu-surface p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-cu-text-muted">
            <span>Most Active Rule</span>
            <TrendingUp className="h-3.5 w-3.5 text-amber-500" />
          </div>
          <p className="mt-1 truncate text-sm font-semibold text-cu-text" title={kpiStats.mostActiveName}>
            {kpiStats.mostActiveName}
          </p>
          {kpiStats.mostActiveCount > 0 && (
            <p className="text-[10px] text-cu-text-muted">{kpiStats.mostActiveCount} executions</p>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400" role="alert">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {tab === "rules" && (
        <div className="space-y-6">
          {!permissions.loading && !canManageAutomations ? (
            <div
              data-testid="automations-readonly-banner"
              className="flex items-center gap-2.5 rounded-xl border border-cu-border bg-cu-surface px-4 py-3 text-xs text-cu-text-secondary"
            >
              <Lock className="h-4 w-4 shrink-0 text-cu-text-muted" />
              <span>
                You are viewing automations in read-only mode as{" "}
                <strong className="text-cu-text">{permissions.roleLabel}</strong>. Creating, editing, toggling, or deleting automations is restricted to Workspace Owners and Admins.
              </span>
            </div>
          ) : (
          /* Connected Visual Flow Builder */
          <form
            data-testid="automation-builder"
            onSubmit={saveRule}
            className="rounded-2xl border border-cu-border bg-cu-surface p-5 shadow-cu-1 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cu-accent-soft text-cu-accent-text">
                  <Zap className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-cu-text">
                    {editingId ? "Edit Automation Flow" : "Create Connected Automation Flow"}
                  </h2>
                  <p className="text-[11px] text-cu-text-muted">
                    Scope → When Trigger → If Conditions (AND/OR) → Then Chained Actions
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {editingId && (
                  <button
                    type="button"
                    onClick={resetBuilder}
                    className="h-8 rounded-lg border border-cu-border bg-cu-page px-3 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
                  >
                    Cancel Edit
                  </button>
                )}
                <PrimaryButton type="submit">
                  <Zap className="h-3.5 w-3.5" /> Save automation
                </PrimaryButton>
              </div>
            </div>

            {/* Step 1: Scope & Name Card */}
            <div className="rounded-xl border border-cu-border bg-cu-page p-3.5">
              <div className="mb-2 flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <Layers className="h-3 w-3" /> 1. Scope & Name
                </span>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <input
                  className={`${fieldClass} sm:col-span-1`}
                  placeholder="Automation name (e.g. Escalate Urgent Tasks)"
                  aria-label="Automation name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <select
                  aria-label="Automation scope level"
                  value={scopeType}
                  onChange={(e) => {
                    setScopeType(e.target.value as AutomationScopeType);
                    setScopeId("");
                  }}
                  className={fieldClass}
                >
                  <option value="workspace">Scope: Entire Workspace</option>
                  <option value="space">Scope: Specific Space</option>
                  <option value="folder">Scope: Specific Folder</option>
                  <option value="list">Scope: Specific List</option>
                </select>
                {scopeType !== "workspace" ? (
                  <select
                    aria-label="Automation target scope"
                    value={scopeId}
                    onChange={(e) => setScopeId(e.target.value)}
                    className={fieldClass}
                  >
                    <option value="">Select {scopeType}...</option>
                    {scopeTargets.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex items-center rounded-md border border-dashed border-cu-border bg-cu-surface/50 px-3 text-xs text-cu-text-muted">
                    Applies to all Spaces, Folders, and Lists
                  </div>
                )}
              </div>
            </div>

            {/* Flow Connector */}
            <div className="flex justify-center -my-2">
              <div className="flex flex-col items-center">
                <div className="h-3 w-px bg-cu-border-strong" />
                <div className="flex h-5 w-5 items-center justify-center rounded-full border border-cu-border bg-cu-elevated text-cu-accent">
                  <ArrowDown className="h-3 w-3" />
                </div>
                <div className="h-3 w-px bg-cu-border-strong" />
              </div>
            </div>

            {/* Connected 3-Stage Visual Canvas */}
            <div className="grid gap-4 lg:grid-cols-3">
              {/* Step 2: WHEN (Trigger + Optional From -> To) */}
              <div className="rounded-xl border border-indigo-500/30 bg-cu-page p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    2. When (Trigger)
                  </span>
                  <span className="text-[10px] text-cu-text-muted">Live event</span>
                </div>
                <select
                  aria-label="Trigger"
                  className={fieldClass}
                  value={triggerKind}
                  onChange={(e) => {
                    setTriggerKind(e.target.value as AutomationTriggerKind);
                    setTriggerFrom("");
                    setTriggerTo("");
                  }}
                >
                  {TRIGGER_CATEGORIES.map((cat) => (
                    <optgroup key={cat} label={cat}>
                      {TRIGGER_CATALOG.filter((t) => t.category === cat).map((t) => (
                        <option key={t.kind} value={t.kind}>
                          {t.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                {(triggerKind === "status_changed" || triggerKind === "priority_changed") && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-cu-border bg-cu-surface/60 p-2.5">
                    <div>
                      <label className="mb-1 block text-[10px] font-semibold uppercase text-cu-text-muted">
                        From (Optional)
                      </label>
                      <select
                        aria-label="Trigger from value"
                        value={triggerFrom}
                        onChange={(e) => setTriggerFrom(e.target.value)}
                        className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                      >
                        <option value="">Any</option>
                        {triggerKind === "status_changed" ? (
                          <>
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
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
                    <div>
                      <label className="mb-1 block text-[10px] font-semibold uppercase text-cu-text-muted">
                        To (Optional)
                      </label>
                      <select
                        aria-label="Trigger to value"
                        value={triggerTo}
                        onChange={(e) => setTriggerTo(e.target.value)}
                        className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                      >
                        <option value="">Any</option>
                        {triggerKind === "status_changed" ? (
                          <>
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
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
                  </div>
                )}

                <p className="text-[11px] leading-relaxed text-cu-text-muted">
                  Fires automatically in real time whenever a matching change happens anywhere in the selected scope.
                </p>
              </div>

              {/* Step 3: AND IF / OR IF (Multi-Condition Stack) */}
              <div className="rounded-xl border border-amber-500/30 bg-cu-page p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    3. If (Conditions)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Condition combinator"
                      className="h-6 rounded border border-cu-border bg-cu-surface px-1.5 text-[11px] font-semibold text-cu-text"
                      value={combinator}
                      onChange={(e) => setCombinator(e.target.value as "AND" | "OR")}
                    >
                      <option value="AND">Match ALL (AND)</option>
                      <option value="OR">Match ANY (OR)</option>
                    </select>
                    <button
                      type="button"
                      data-testid="auto-add-condition"
                      onClick={() =>
                        setRules((prev) => [
                          ...prev,
                          { field: "priority", operator: "eq", value: "high" },
                        ])
                      }
                      className="inline-flex h-6 items-center gap-0.5 rounded border border-cu-border bg-cu-surface px-1.5 text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover"
                    >
                      <Plus className="h-3 w-3" /> Add
                    </button>
                  </div>
                </div>

                {rules.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-cu-border p-3 text-center text-[11px] text-cu-text-muted">
                    No conditions — runs on every matching trigger.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {rules.map((rule, idx) => {
                      const hideValue = rule.operator === "is_set" || rule.operator === "is_empty";
                      return (
                        <div
                          key={idx}
                          className="space-y-1.5 rounded-lg border border-cu-border bg-cu-surface/60 p-2"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            {idx > 0 && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                                {combinator}
                              </span>
                            )}
                            <select
                              className="h-7 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                              value={rule.field}
                              aria-label={`Condition field ${idx + 1}`}
                              onChange={(e) => {
                                const nextField = e.target.value as AutomationConditionField;
                                const defaultVal =
                                  nextField === "status"
                                    ? "in_progress"
                                    : nextField === "priority"
                                      ? "high"
                                      : nextField === "list_id"
                                        ? hierarchyQuery.data?.lists[0]?.id ?? ""
                                        : nextField === "assignee"
                                          ? (people.data ?? [])[0]?.id ?? ""
                                          : nextField === "time_estimate_minutes"
                                            ? "120"
                                            : "";
                                setRules((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, field: nextField, value: defaultVal } : r
                                  )
                                );
                              }}
                            >
                              <option value="status">Status</option>
                              <option value="priority">Priority</option>
                              <option value="task_name">Task Name</option>
                              <option value="list_id">List</option>
                              <option value="assignee">Assignee</option>
                              <option value="tag">Tag</option>
                              <option value="due_date">Due Date</option>
                              <option value="time_estimate_minutes">Time Estimate (min)</option>
                            </select>

                            <select
                              className="h-7 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                              value={rule.operator}
                              aria-label={`Condition operator ${idx + 1}`}
                              onChange={(e) =>
                                setRules((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, operator: e.target.value as AutomationConditionOperator }
                                      : r
                                  )
                                )
                              }
                            >
                              <option value="eq">is</option>
                              <option value="neq">is not</option>
                              <option value="contains">contains</option>
                              <option value="not_contains">does not contain</option>
                              <option value="gt">greater than</option>
                              <option value="lt">less than</option>
                              <option value="is_set">is set</option>
                              <option value="is_empty">is empty</option>
                            </select>

                            <button
                              type="button"
                              aria-label="Remove condition"
                              className="ml-auto rounded p-1 text-cu-text-muted hover:text-red-500"
                              onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {!hideValue && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {rule.field === "status" ? (
                                <>
                                  <input
                                    list={`cu-status-opts-${idx}`}
                                    className="h-7 min-w-[100px] flex-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text"
                                    value={rule.value}
                                    aria-label={`Condition value ${idx + 1}`}
                                    placeholder="todo, in_progress, completed"
                                    onChange={(e) =>
                                      setRules((prev) =>
                                        prev.map((r, i) =>
                                          i === idx ? { ...r, value: e.target.value } : r
                                        )
                                      )
                                    }
                                  />
                                  <datalist id={`cu-status-opts-${idx}`}>
                                    <option value="todo">To Do</option>
                                    <option value="in_progress">In Progress</option>
                                    <option value="completed">Completed</option>
                                  </datalist>
                                  <div className="flex gap-1">
                                    {(
                                      [
                                        { k: "todo", l: "To Do" },
                                        { k: "in_progress", l: "In Progress" },
                                        { k: "completed", l: "Completed" },
                                      ] as const
                                    ).map((opt) => (
                                      <button
                                        key={opt.k}
                                        type="button"
                                        onClick={() =>
                                          setRules((prev) =>
                                            prev.map((r, i) =>
                                              i === idx ? { ...r, value: opt.k } : r
                                            )
                                          )
                                        }
                                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                          rule.value === opt.k
                                            ? "bg-cu-accent text-white"
                                            : "bg-cu-page text-cu-text-muted hover:bg-cu-hover"
                                        }`}
                                      >
                                        {opt.l}
                                      </button>
                                    ))}
                                  </div>
                                </>
                              ) : rule.field === "priority" ? (
                                <select
                                  className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                                  value={rule.value}
                                  aria-label={`Condition value ${idx + 1}`}
                                  onChange={(e) =>
                                    setRules((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                                    )
                                  }
                                >
                                  <option value="urgent">Urgent</option>
                                  <option value="high">High</option>
                                  <option value="normal">Normal</option>
                                  <option value="low">Low</option>
                                </select>
                              ) : rule.field === "list_id" ? (
                                <select
                                  className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                                  value={rule.value}
                                  aria-label={`Condition value ${idx + 1}`}
                                  onChange={(e) =>
                                    setRules((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                                    )
                                  }
                                >
                                  <option value="">Select list...</option>
                                  {(hierarchyQuery.data?.lists ?? []).map((l) => (
                                    <option key={l.id} value={l.id}>
                                      {l.name}
                                    </option>
                                  ))}
                                </select>
                              ) : rule.field === "assignee" ? (
                                <select
                                  className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                                  value={rule.value}
                                  aria-label={`Condition value ${idx + 1}`}
                                  onChange={(e) =>
                                    setRules((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                                    )
                                  }
                                >
                                  <option value="">Select member...</option>
                                  {(people.data ?? []).map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.signUpFullName || p.signUpEmail}
                                    </option>
                                  ))}
                                </select>
                              ) : rule.field === "due_date" ? (
                                <input
                                  type="date"
                                  className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text"
                                  value={rule.value}
                                  aria-label={`Condition value ${idx + 1}`}
                                  onChange={(e) =>
                                    setRules((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                                    )
                                  }
                                />
                              ) : (
                                <input
                                  className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text"
                                  value={rule.value}
                                  aria-label={`Condition value ${idx + 1}`}
                                  placeholder={
                                    rule.field === "time_estimate_minutes"
                                      ? "Minutes (e.g. 120)"
                                      : rule.field === "tag"
                                        ? "Tag name..."
                                        : "Enter keyword..."
                                  }
                                  onChange={(e) =>
                                    setRules((prev) =>
                                      prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                                    )
                                  }
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Step 4: THEN (Reorderable Chained Actions) */}
              <div className="rounded-xl border border-emerald-500/30 bg-cu-page p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    4. Then (Actions Chain)
                  </span>
                  <button
                    type="button"
                    data-testid="auto-add-action"
                    onClick={() =>
                      setActions((prev) => [...prev, { type: "add_tag", tag: "Automated" }])
                    }
                    className="inline-flex h-6 items-center gap-0.5 rounded border border-cu-border bg-cu-surface px-1.5 text-[11px] font-medium text-cu-text-secondary hover:bg-cu-hover"
                  >
                    <Plus className="h-3 w-3" /> Add Action
                  </button>
                </div>

                <div className="space-y-2">
                  {actions.map((act, idx) => (
                    <div
                      key={idx}
                      className="space-y-1.5 rounded-lg border border-cu-border bg-cu-surface/60 p-2"
                    >
                      <div className="flex items-center gap-1">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                          {idx + 1}
                        </span>
                        <select
                          className="h-7 flex-1 rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                          value={act.type}
                          aria-label={`Action type ${idx + 1}`}
                          onChange={(e) => {
                            const t = e.target.value as AutomationActionV2["type"];
                            const firstUser = (people.data ?? [])[0]?.id ?? "";
                            const firstList = (hierarchyQuery.data?.lists ?? [])[0]?.id ?? "";
                            let nextAct: AutomationActionV2;
                            if (t === "comment") nextAct = { type: "comment", body: "Automated update on {{task_name}}." };
                            else if (t === "set_priority") nextAct = { type: "set_priority", priority: "high" };
                            else if (t === "set_status") nextAct = { type: "set_status", status: "in_progress" };
                            else if (t === "add_tag") nextAct = { type: "add_tag", tag: "Escalated" };
                            else if (t === "remove_tag") nextAct = { type: "remove_tag", tag: "Needs Triage" };
                            else if (t === "set_due_date") nextAct = { type: "set_due_date", due_date: "+2d" };
                            else if (t === "set_estimate") nextAct = { type: "set_estimate", minutes: 120 };
                            else if (t === "move_list") nextAct = { type: "move_list", list_id: firstList };
                            else if (t === "create_subtask") nextAct = { type: "create_subtask", name: "Review deliverables" };
                            else if (t === "assign") nextAct = { type: "assign", user_id: firstUser };
                            else nextAct = { type: "inbox", user_id: firstUser, title: "Automation triggered" };
                            setActions((prev) => prev.map((a, i) => (i === idx ? nextAct : a)));
                          }}
                        >
                          <option value="comment">Post Comment</option>
                          <option value="set_status">Change Status</option>
                          <option value="set_priority">Change Priority</option>
                          <option value="add_tag">Add Tag</option>
                          <option value="remove_tag">Remove Tag</option>
                          <option value="set_due_date">Set Due Date</option>
                          <option value="set_estimate">Set Time Estimate</option>
                          <option value="assign">Assign Member</option>
                          <option value="move_list">Move to List</option>
                          <option value="create_subtask">Create Subtask</option>
                          <option value="inbox">Send Notification</option>
                        </select>
                        <button
                          type="button"
                          aria-label="Move action up"
                          disabled={idx === 0}
                          onClick={() => moveAction(idx, -1)}
                          className="rounded p-1 text-cu-text-muted hover:bg-cu-hover disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="Move action down"
                          disabled={idx === actions.length - 1}
                          onClick={() => moveAction(idx, 1)}
                          className="rounded p-1 text-cu-text-muted hover:bg-cu-hover disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        {actions.length > 1 && (
                          <button
                            type="button"
                            aria-label="Remove action"
                            className="rounded p-1 text-cu-text-muted hover:text-red-500"
                            onClick={() => setActions((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      {act.type === "comment" && (
                        <div className="space-y-1">
                          <input
                            className="h-7 w-full rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text"
                            value={act.body}
                            placeholder="Comment text..."
                            onChange={(e) =>
                              setActions((prev) =>
                                prev.map((a, i) => (i === idx ? { type: "comment", body: e.target.value } : a))
                              )
                            }
                          />
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[10px] text-cu-text-muted">Insert:</span>
                            {COMMENT_VAR_CHIPS.map((chip) => (
                              <button
                                key={chip.token}
                                type="button"
                                onClick={() =>
                                  setActions((prev) =>
                                    prev.map((a, i) =>
                                      i === idx && a.type === "comment"
                                        ? { ...a, body: `${a.body}${a.body.endsWith(" ") || !a.body ? "" : " "}${chip.token}` }
                                        : a
                                    )
                                  )
                                }
                                className="rounded bg-cu-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-cu-accent-text hover:opacity-85"
                              >
                                +{chip.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {act.type === "set_priority" && (
                        <select
                          aria-label="Action priority"
                          className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                          value={act.priority}
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((a, i) => (i === idx ? { type: "set_priority", priority: e.target.value } : a))
                            )
                          }
                        >
                          <option value="urgent">Urgent</option>
                          <option value="high">High</option>
                          <option value="normal">Normal</option>
                          <option value="low">Low</option>
                        </select>
                      )}

                      {act.type === "set_status" && (
                        <select
                          aria-label="Action status"
                          className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                          value={act.status}
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((a, i) => (i === idx ? { type: "set_status", status: e.target.value } : a))
                            )
                          }
                        >
                          <option value="todo">To Do</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                        </select>
                      )}

                      {(act.type === "add_tag" || act.type === "remove_tag") && (
                        <input
                          className="h-7 w-full rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text"
                          value={act.tag}
                          placeholder="Tag name..."
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((a, i) => (i === idx ? { type: act.type, tag: e.target.value } : a))
                            )
                          }
                        />
                      )}

                      {act.type === "set_due_date" && (
                        <div className="space-y-1">
                          <div className="flex flex-wrap gap-1">
                            {["today", "+1d", "+2d", "+3d", "+1w"].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() =>
                                  setActions((prev) =>
                                    prev.map((a, i) =>
                                      i === idx ? { type: "set_due_date", due_date: preset } : a
                                    )
                                  )
                                }
                                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  act.due_date === preset
                                    ? "bg-cu-accent text-white"
                                    : "bg-cu-page text-cu-text-muted hover:bg-cu-hover"
                                }`}
                              >
                                {preset === "today" ? "Today" : preset}
                              </button>
                            ))}
                          </div>
                          <input
                            className="h-7 w-full rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text"
                            value={act.due_date}
                            placeholder="+2d, +1w, today, or YYYY-MM-DD"
                            onChange={(e) =>
                              setActions((prev) =>
                                prev.map((a, i) =>
                                  i === idx ? { type: "set_due_date", due_date: e.target.value } : a
                                )
                              )
                            }
                          />
                        </div>
                      )}

                      {act.type === "set_estimate" && (
                        <div className="flex flex-wrap items-center gap-1">
                          {[
                            { l: "30m", m: 30 },
                            { l: "1h", m: 60 },
                            { l: "2h", m: 120 },
                            { l: "4h", m: 240 },
                            { l: "1d", m: 480 },
                          ].map((p) => (
                            <button
                              key={p.l}
                              type="button"
                              onClick={() =>
                                setActions((prev) =>
                                  prev.map((a, i) =>
                                    i === idx ? { type: "set_estimate", minutes: p.m } : a
                                  )
                                )
                              }
                              className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                                act.minutes === p.m
                                  ? "bg-cu-accent text-white"
                                  : "bg-cu-page text-cu-text-muted hover:bg-cu-hover"
                              }`}
                            >
                              {p.l}
                            </button>
                          ))}
                        </div>
                      )}

                      {act.type === "move_list" && (
                        <select
                          aria-label="Action target list"
                          className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                          value={act.list_id}
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((a, i) =>
                                i === idx ? { type: "move_list", list_id: e.target.value } : a
                              )
                            )
                          }
                        >
                          <option value="">Select destination list...</option>
                          {(hierarchyQuery.data?.lists ?? []).map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      )}

                      {act.type === "create_subtask" && (
                        <input
                          className="h-7 w-full rounded border border-cu-border bg-cu-page px-2 text-[11px] text-cu-text"
                          value={act.name}
                          placeholder="Subtask name..."
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((a, i) =>
                                i === idx ? { type: "create_subtask", name: e.target.value } : a
                              )
                            )
                          }
                        />
                      )}

                      {(act.type === "assign" || act.type === "inbox") && (
                        <select
                          aria-label="Action target member"
                          className="h-7 w-full rounded border border-cu-border bg-cu-page px-1.5 text-[11px] text-cu-text"
                          value={act.user_id}
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((a, i) =>
                                i === idx
                                  ? act.type === "assign"
                                    ? { type: "assign", user_id: e.target.value }
                                    : { type: "inbox", user_id: e.target.value, title: act.title }
                                  : a
                              )
                            )
                          }
                        >
                          <option value="">Select member...</option>
                          {(people.data ?? []).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.signUpFullName || p.signUpEmail}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Live Plain-English Rule Preview Banner */}
            <div
              data-testid="automation-rule-preview"
              className="flex items-start gap-2.5 rounded-xl border border-cu-accent/25 bg-cu-accent-soft/60 px-3.5 py-2.5 text-xs text-cu-text"
            >
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-cu-accent" />
              <div>
                <span className="font-semibold text-cu-accent-text">Live Rule Preview: </span>
                <span>{liveRulePreview}</span>
              </div>
            </div>
          </form>
          )}

          {/* Filter Bar for Active Rules */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cu-text-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search automations..."
                aria-label="Search automation rules"
                className="h-8 w-full rounded-lg border border-cu-border bg-cu-surface pl-8 pr-3 text-xs text-cu-text placeholder:text-cu-text-muted focus:border-cu-accent focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "paused")}
              className="h-8 rounded-lg border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="paused">Paused Only</option>
            </select>
            <select
              aria-label="Filter by scope"
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as "all" | AutomationScopeType)}
              className="h-8 rounded-lg border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text"
            >
              <option value="all">All Scopes</option>
              <option value="workspace">Workspace</option>
              <option value="space">Space</option>
              <option value="folder">Folder</option>
              <option value="list">List</option>
            </select>
            <select
              aria-label="Filter by trigger"
              value={triggerFilter}
              onChange={(e) => setTriggerFilter(e.target.value)}
              className="h-8 rounded-lg border border-cu-border bg-cu-surface px-2.5 text-xs text-cu-text"
            >
              <option value="all">All Triggers</option>
              {TRIGGER_CATALOG.map((t) => (
                <option key={t.kind} value={t.kind}>
                  {t.shortLabel}
                </option>
              ))}
            </select>
          </div>

          {/* Existing Automations List */}
          {filteredRules.length === 0 ? (
            <EmptyCreate
              title={(automations.data ?? []).length === 0 ? "No automations yet" : "No matching automations"}
              body="Create your first connected automation above or browse ready-to-use ClickUp templates."
              label="Browse Templates"
              onClick={() => setTab("templates")}
            />
          ) : (
            <div className="space-y-3">
              {filteredRules.map((auto) => {
                const stats = runStatsByAutomation.get(auto.id);
                return (
                  <div
                    key={auto.id}
                    data-testid="automation-row"
                    className={`rounded-xl border bg-cu-surface p-4 transition-all ${
                      auto.enabled ? "border-cu-border" : "border-cu-border/60 opacity-75"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-cu-text">{auto.name}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              auto.enabled
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : "bg-slate-500/15 text-cu-text-muted"
                            }`}
                          >
                            {auto.enabled ? "Active" : "Paused"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-cu-border bg-cu-page px-2 py-0.5 text-[10px] text-cu-text-secondary">
                            <FolderKanban className="h-2.5 w-2.5 text-cu-accent" />
                            {scopeLabelOf(auto.scopeType, auto.scopeId)}
                          </span>
                        </div>

                        {/* Human-Readable Flow Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="rounded-md bg-indigo-500/10 px-2 py-0.5 font-medium text-indigo-700 dark:text-indigo-300">
                            When: {triggerLabelOf(auto.triggerKind)}
                          </span>
                          {auto.conditions.rules.length > 0 && (
                            <>
                              <ArrowRight className="h-3 w-3 text-cu-text-muted" />
                              <span className="rounded-md bg-amber-500/10 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
                                If:{" "}
                                {auto.conditions.rules
                                  .map((r) => formatConditionPill(r, { peopleById, listsById }))
                                  .join(` ${auto.conditions.combinator} `)}
                              </span>
                            </>
                          )}
                          <ArrowRight className="h-3 w-3 text-cu-text-muted" />
                          <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                            Then:{" "}
                            {auto.actions
                              .map((a) => formatActionHuman(a, { peopleById, listsById }))
                              .join(" → ")}
                          </span>
                        </div>

                        <p className="text-[11px] text-cu-text-muted">
                          {stats
                            ? `${stats.count} ${stats.count === 1 ? "run" : "runs"} · Last ran ${new Date(stats.lastAt).toLocaleString()}`
                            : "No runs recorded yet"}
                        </p>
                      </div>

                      {canManageAutomations ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            void toggleAutomationV2(auto.id, !auto.enabled).then(() => {
                              toast.success(auto.enabled ? "Automation paused." : "Automation enabled.");
                              return refresh();
                            });
                          }}
                          className={`inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                            auto.enabled
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                              : "border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                          }`}
                        >
                          {auto.enabled ? "Pause" : "Enable"}
                        </button>
                        <button
                          type="button"
                          data-testid={`auto-test-run-${auto.id}`}
                          onClick={() => {
                            setTestRule(auto);
                            setTestTaskId(hierarchyQuery.data?.tasks[0]?.id ?? "");
                            setLastExecutedTaskId(null);
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-cu-accent/30 bg-cu-accent-soft px-2.5 text-xs font-semibold text-cu-accent-text hover:opacity-90"
                        >
                          <FlaskConical className="h-3 w-3" /> Dry-Run & Test
                        </button>
                        <button
                          type="button"
                          aria-label="Duplicate rule"
                          title="Duplicate rule"
                          onClick={() => {
                            void saveAutomationV2({
                              workspaceId,
                              name: `${auto.name} (Copy)`,
                              enabled: auto.enabled,
                              triggerKind: auto.triggerKind,
                              scopeType: auto.scopeType,
                              scopeId: auto.scopeId,
                              conditions: auto.conditions,
                              actions: auto.actions,
                            }).then(() => {
                              toast.success("Automation duplicated.");
                              return refresh();
                            });
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Edit rule"
                          title="Edit rule"
                          onClick={() => loadIntoBuilder(auto)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-secondary hover:bg-cu-hover"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete rule"
                          title="Delete rule"
                          onClick={() => {
                            void deleteAutomationV2(auto.id).then(() => {
                              toast.success("Automation deleted.");
                              return refresh();
                            });
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-cu-border bg-cu-page text-cu-text-muted hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-cu-border bg-cu-page px-2 py-1 text-[11px] text-cu-text-muted">
                          <Lock className="h-3 w-3" /> Read-only
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TEMPLATES GALLERY */}
      {tab === "templates" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {templateCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setTemplateCategory(cat)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  templateCategory === cat
                    ? "bg-cu-accent text-white"
                    : "border border-cu-border bg-cu-surface text-cu-text-secondary hover:bg-cu-hover"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex flex-col justify-between rounded-xl border border-cu-border bg-cu-surface p-4 shadow-cu-1 hover:border-cu-accent/50 transition-all"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-cu-accent-soft px-2.5 py-0.5 text-[10px] font-semibold text-cu-accent-text">
                      {tpl.category}
                    </span>
                    <Zap className="h-4 w-4 text-cu-accent" />
                  </div>
                  <h3 className="text-sm font-semibold text-cu-text">{tpl.name}</h3>
                  <p className="text-xs leading-relaxed text-cu-text-secondary">{tpl.description}</p>

                  {/* Visual When -> Then Preview */}
                  <div className="space-y-1 rounded-lg border border-cu-border bg-cu-page p-2.5 text-[11px]">
                    <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                      <span className="font-bold uppercase text-[9px]">When</span>
                      <span className="truncate font-medium">{triggerLabelOf(tpl.triggerKind)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                      <span className="font-bold uppercase text-[9px]">Then</span>
                      <span className="truncate font-medium">
                        {tpl.actions
                          .map((a) => formatActionHuman(a, { peopleById, listsById }))
                          .join(" → ")}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!canManageAutomations}
                  title={!canManageAutomations ? "Only Workspace Owners and Admins can install templates." : undefined}
                  onClick={() =>
                    loadIntoBuilder({
                      name: tpl.name,
                      triggerKind: tpl.triggerKind,
                      conditions: tpl.conditions,
                      actions: tpl.actions,
                    })
                  }
                  className="mt-4 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-cu-accent text-xs font-semibold text-white hover:bg-cu-accent-hover transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Sparkles className="h-3.5 w-3.5" /> {canManageAutomations ? "Use Template" : "Admin Only"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* EXPANDABLE ACTIVITY / AUDIT LOG */}
      {tab === "history" && (
        <div
          data-testid="automation-run-history"
          className="rounded-2xl border border-cu-border bg-cu-surface overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-cu-border bg-cu-page/50 px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-cu-text">Automation Activity Log</h3>
              <p className="text-[11px] text-cu-text-muted">
                Click any execution row to inspect Before → After task changes and executed actions
              </p>
            </div>
            <span className="rounded-full bg-cu-page px-2.5 py-0.5 text-xs font-semibold text-cu-text-secondary border border-cu-border">
              {(runs.data ?? []).length} entries
            </span>
          </div>

          {(runs.data ?? []).length === 0 ? (
            <div className="p-8 text-center text-xs text-cu-text-muted">
              No automation executions yet. Mutate a matching task or use Dry-Run & Test to see real execution traces here.
            </div>
          ) : (
            <ul className="divide-y divide-cu-border text-xs">
              {(runs.data ?? []).map((run) => {
                const rule = (automations.data ?? []).find((a) => a.id === run.automationId);
                const resolvedTaskName = run.taskId ? taskNameById.get(run.taskId) : null;
                const isExpanded = Boolean(expandedRunIds[run.id]);
                const beforeRows = formatKeyValueSummary(run.beforeState);
                const afterRows = formatKeyValueSummary(run.afterState);

                return (
                  <li key={run.id} data-testid="automation-run-row" className="transition-colors hover:bg-cu-hover/30">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setExpandedRunIds((prev) => ({ ...prev, [run.id]: !prev[run.id] }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setExpandedRunIds((prev) => ({ ...prev, [run.id]: !prev[run.id] }));
                        }
                      }}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-cu-text-muted" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-cu-text-muted" />
                          )}
                          <span className="font-semibold text-cu-text">
                            {rule?.name ?? "Workspace Automation"}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              run.status === "succeeded"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : run.status === "skipped"
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  : "bg-red-500/15 text-red-600 dark:text-red-400"
                            }`}
                          >
                            {formatStatusLabel(run.status)}
                          </span>
                          {run.taskId && (
                            <Link
                              href={`/t/${run.taskId}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 rounded-md bg-cu-page px-2 py-0.5 text-[11px] font-medium text-cu-accent-text hover:underline border border-cu-border"
                            >
                              {resolvedTaskName ?? "Open Task"}
                              <ExternalLink className="h-2.5 w-2.5" />
                            </Link>
                          )}
                        </div>
                        <p className="pl-5 text-[11px] text-cu-text-secondary">
                          {run.detail
                            .replace(/\bstatus_changed\b/g, "Status Changed")
                            .replace(/\bpriority_changed\b/g, "Priority Changed")
                            .replace(/\btask_created\b/g, "Task Created")
                            .replace(/\bassignee_changed\b/g, "Assignee Changed")}
                        </p>
                        {run.actionsExecuted.length > 0 && (
                          <div className="flex flex-wrap gap-1 pl-5 pt-0.5">
                            {run.actionsExecuted.map((act, i) => {
                              const [actKind, actDetail] = act.split(":");
                              return (
                                <span
                                  key={i}
                                  className="rounded bg-cu-page border border-cu-border px-1.5 py-0.5 text-[10px] font-medium text-cu-text-secondary"
                                >
                                  {formatActionLabel(actKind)}
                                  {actDetail ? ` · ${formatStatusLabel(actDetail)}` : ""}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-cu-text-muted">
                        {new Date(run.createdAt).toLocaleString()}
                      </span>
                    </div>

                    {/* Expandable Before -> After Trace */}
                    {isExpanded && (
                      <div className="border-t border-cu-border bg-cu-page/60 px-9 py-3">
                        {beforeRows.length === 0 && afterRows.length === 0 ? (
                          <p className="text-[11px] text-cu-text-muted">
                            No field-level state diff recorded for this execution.
                          </p>
                        ) : (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="rounded-lg border border-cu-border bg-cu-surface p-2.5">
                              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-cu-text-muted">
                                Before Execution
                              </p>
                              <dl className="space-y-1 text-[11px]">
                                {beforeRows.map((row) => (
                                  <div key={row.label} className="flex justify-between gap-2">
                                    <dt className="text-cu-text-muted">{row.label}</dt>
                                    <dd className="font-medium text-cu-text">{row.value}</dd>
                                  </div>
                                ))}
                              </dl>
                            </div>
                            <div className="rounded-lg border border-emerald-500/30 bg-cu-surface p-2.5">
                              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                                After Execution
                              </p>
                              <dl className="space-y-1 text-[11px]">
                                {afterRows.map((row) => (
                                  <div key={row.label} className="flex justify-between gap-2">
                                    <dt className="text-cu-text-muted">{row.label}</dt>
                                    <dd className="font-semibold text-cu-text">{row.value}</dd>
                                  </div>
                                ))}
                              </dl>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Dry-Run Evaluation & Live Test Run Modal */}
      <CuDialog
        open={Boolean(testRule)}
        onOpenChange={(open) => {
          if (!open) setTestRule(null);
        }}
        title={testRule ? `Dry-Run & Test: ${testRule.name}` : "Test Automation"}
        description="Preview condition evaluation and predicted changes before executing live against Supabase."
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-cu-text-secondary">
              Select a workspace task to evaluate
            </label>
            <select
              aria-label="Target task for test run"
              value={testTaskId}
              onChange={(e) => {
                setTestTaskId(e.target.value);
                setLastExecutedTaskId(null);
              }}
              className={fieldClass}
            >
              <option value="">Choose a task...</option>
              {(hierarchyQuery.data?.tasks ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.taskName} ({formatStatusLabel(t.status)})
                </option>
              ))}
            </select>
          </div>

          {dryRunPreview && (
            <div data-testid="automation-dry-run-preview" className="space-y-3 rounded-xl border border-cu-border bg-cu-page p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-cu-text">Dry-Run Evaluation</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    dryRunPreview.wouldExecute
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  }`}
                >
                  {dryRunPreview.wouldExecute ? "Conditions Match" : "Conditions Would Skip"}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-cu-text-muted">Scope check</span>
                  <span className={dryRunPreview.scopeMatched ? "font-medium text-emerald-600 dark:text-emerald-400" : "font-medium text-amber-600"}>
                    {dryRunPreview.scopeMatched ? "Matches scope" : "Outside rule scope"}
                  </span>
                </div>
                {dryRunPreview.conditionDetails.map((d, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-cu-text-secondary">{d.label}</span>
                    <span className={d.passed ? "shrink-0 font-medium text-emerald-600 dark:text-emerald-400" : "shrink-0 font-medium text-amber-600"}>
                      {d.passed ? "Pass" : `Skip (actual: ${d.actual})`}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-cu-border pt-2">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-cu-text-muted">
                  Actions to Execute
                </p>
                <ul className="space-y-1 text-[11px] text-cu-text">
                  {dryRunPreview.predictedActions.map((line, i) => (
                    <li key={i} className="flex items-center gap-1.5">
                      <ArrowRight className="h-3 w-3 shrink-0 text-cu-accent" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {lastExecutedTaskId && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <span>Live execution recorded in Activity Log.</span>
              <Link
                href={`/t/${lastExecutedTaskId}`}
                className="inline-flex items-center gap-1 font-semibold underline"
              >
                Open Task <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTestRule(null)}
              className="h-8 rounded-lg border border-cu-border bg-cu-surface px-3 text-xs font-medium text-cu-text-secondary hover:bg-cu-hover"
            >
              Close
            </button>
            <button
              type="button"
              data-testid="automation-run-live-btn"
              disabled={!testTaskId || runningTest}
              onClick={() => void handleRunTest()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cu-accent px-4 text-xs font-semibold text-white hover:bg-cu-accent-hover disabled:opacity-50"
            >
              <Play className="h-3 w-3" />
              {runningTest ? "Running..." : "Run Live on Task"}
            </button>
          </div>
        </div>
      </CuDialog>
    </HubFrame>
  );
}
