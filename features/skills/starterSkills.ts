export type SkillCategory =
  | "All Skills"
  | "Action Agents"
  | "Summaries & Standups"
  | "Writing & Docs"
  | "Knowledge & Workflows"
  | "Custom Skills";

export const SKILL_CATEGORIES: SkillCategory[] = [
  "All Skills",
  "Action Agents",
  "Summaries & Standups",
  "Writing & Docs",
  "Knowledge & Workflows",
  "Custom Skills",
];

export const SKILL_ACCENTS = [
  { name: "Violet", hex: "#7b68ee" },
  { name: "Indigo", hex: "#4f46e5" },
  { name: "Sky", hex: "#0ea5e9" },
  { name: "Emerald", hex: "#10b981" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Rose", hex: "#f43f5e" },
] as const;

export const SKILL_ICONS = [
  "sparkles",
  "zap",
  "clipboard",
  "bug",
  "target",
  "file-text",
  "mail",
  "shield",
] as const;

export type StarterSkill = {
  id: string;
  title: string;
  description: string;
  category: Exclude<SkillCategory, "All Skills" | "Custom Skills">;
  agentName: string;
  runMode: "chat" | "skill";
  icon: (typeof SKILL_ICONS)[number];
  accentColor: string;
  triggerCommand: string;
  outputFormat: string;
  prompt: string;
  inputPlaceholder: string;
};

/**
 * 8 Default Starter Skills directly mapped 1-to-1 to our real Python LangGraph
 * ClickUp Brain Agents & Supabase pgvector RAG Knowledge Base.
 */
export const STARTER_SKILLS: StarterSkill[] = [
  {
    id: "starter-task-planner",
    title: "Smart Task & Sprint Planner",
    description:
      "Uses Task Agent to turn a goal or notes into a real prioritized ClickUp Task with due date, time estimate, and assignee.",
    category: "Action Agents",
    agentName: "Task Agent",
    runMode: "chat",
    icon: "clipboard",
    accentColor: "#7b68ee",
    triggerCommand: "/create-task",
    outputFormat: "Live Task Action",
    prompt:
      "Create a High priority task called {{notes}} due next Friday with a 2h estimate",
    inputPlaceholder: "Task title or goal (e.g. Launch Mobile Onboarding Redesign)...",
  },
  {
    id: "starter-whiteboard-architect",
    title: "Architecture & Workflow Whiteboard",
    description:
      "Uses Whiteboard Agent to generate a real connected shape-and-arrow diagram directly on a new ClickUp Whiteboard canvas.",
    category: "Action Agents",
    agentName: "Whiteboard Agent",
    runMode: "chat",
    icon: "sparkles",
    accentColor: "#0ea5e9",
    triggerCommand: "/draw-board",
    outputFormat: "Live Whiteboard Action",
    prompt:
      "Create a System Architecture whiteboard with Client App, API Gateway, Application Service, and Postgres Database connected by arrows",
    inputPlaceholder: "Optional: list specific components or flow steps to diagram...",
  },
  {
    id: "starter-kpi-dashboard",
    title: "Executive KPI Dashboard Builder",
    description:
      "Uses Dashboard Agent to build a real 12-column analytical Dashboard with KPI counters, status & priority charts, and active tasks.",
    category: "Action Agents",
    agentName: "Dashboard Agent",
    runMode: "chat",
    icon: "target",
    accentColor: "#4f46e5",
    triggerCommand: "/build-dashboard",
    outputFormat: "Live Dashboard Action",
    prompt:
      "Create an Executive Project Dashboard with task status and priority widgets",
    inputPlaceholder: "Optional: specify focus (Executive, Sprint Velocity, Team Workload)...",
  },
  {
    id: "starter-standup",
    title: "Daily Standup & Workload Digest",
    description:
      "Analyzes live workspace tasks, overdue items, and active priorities into a crisp standup report ready to share or save as a Doc.",
    category: "Summaries & Standups",
    agentName: "Brain Assistant",
    runMode: "skill",
    icon: "zap",
    accentColor: "#10b981",
    triggerCommand: "/standup",
    outputFormat: "Structured Markdown",
    prompt:
      "Create a concise daily standup digest for {{workspace_name}} on {{date}} using {{selected_tasks}}. Group highlights into Completed, In Progress Today, and Blockers or Risks.",
    inputPlaceholder: "Optional: highlight a specific sprint goal or blocker...",
  },
  {
    id: "starter-sop-drafter",
    title: "SOP / PRD Document Drafter",
    description:
      "Uses Workspace Agent to draft and save a structured ClickUp Doc (SOP, PRD, or runbook) directly into your workspace.",
    category: "Writing & Docs",
    agentName: "Workspace Agent",
    runMode: "chat",
    icon: "file-text",
    accentColor: "#0ea5e9",
    triggerCommand: "/draft-doc",
    outputFormat: "Live Doc Action",
    prompt:
      "Create a doc titled {{notes}} covering Overview, Goals, Scope, Milestones, and Verification Checklist",
    inputPlaceholder: "Document title (e.g. Q1 Product Release SOP)...",
  },
  {
    id: "starter-meeting-scheduler",
    title: "Meeting Agenda & Follow-Up Scheduler",
    description:
      "Uses Workspace Agent to schedule a workspace Meeting with a SyncUp room, structured agenda, and live invite notifications.",
    category: "Writing & Docs",
    agentName: "Workspace Agent",
    runMode: "chat",
    icon: "mail",
    accentColor: "#7b68ee",
    triggerCommand: "/schedule-meeting",
    outputFormat: "Live Meeting Action",
    prompt:
      "Schedule a meeting called {{notes}} for tomorrow with a clear agenda and follow-up action checklist",
    inputPlaceholder: "Meeting name & attendees (e.g. Sprint Review with Engineering)...",
  },
  {
    id: "starter-automation-designer",
    title: "Automation Workflow Designer",
    description:
      "Owner/Admin: creates a live When → If → Then automation rule. Employee: cleanly drafts the automation blueprint while enforcing RBAC.",
    category: "Knowledge & Workflows",
    agentName: "Workspace Agent (RBAC)",
    runMode: "chat",
    icon: "shield",
    accentColor: "#f59e0b",
    triggerCommand: "/automate",
    outputFormat: "Live Automation / Blueprint",
    prompt:
      "Create a workspace automation when status changes to In Progress set priority to High and post a comment",
    inputPlaceholder: "Describe trigger & action (e.g. when task moves to In Progress set High priority)...",
  },
  {
    id: "starter-clickup-expert",
    title: "ClickUp Product & Workspace Expert",
    description:
      "Uses Supabase pgvector RAG to answer ClickUp product, Task Views, RBAC, Templates, Whiteboards & Automations questions accurately.",
    category: "Knowledge & Workflows",
    agentName: "Vector RAG Assistant",
    runMode: "chat",
    icon: "bug",
    accentColor: "#f43f5e",
    triggerCommand: "/ask-clickup",
    outputFormat: "Vector RAG Answer",
    prompt:
      "Explain how ClickUp handles {{notes}} in this workspace, including views, templates, automations, and RBAC permissions.",
    inputPlaceholder: "Ask anything about ClickUp features (e.g. Protected Views, Estimates, or RBAC)...",
  },
];

export function interpolateSkillPrompt(
  template: string,
  vars: { workspaceName: string; selectedTasksSummary: string; date: string; notes?: string }
): string {
  const cleanNotes = (vars.notes || "").trim();
  return template
    .replace(/\{\{\s*workspace_name\s*\}\}/gi, vars.workspaceName || "Workspace")
    .replace(
      /\{\{\s*selected_tasks\s*\}\}/gi,
      vars.selectedTasksSummary || "current active workspace tasks"
    )
    .replace(/\{\{\s*date\s*\}\}/gi, vars.date)
    .replace(/\{\{\s*notes\s*\}\}/gi, cleanNotes || "Workspace Deliverable");
}

/**
 * Extracts clean actionable task titles from Skill Markdown bullet/numbered lines.
 */
export function extractActionableTasksFromOutput(markdown: string): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of markdown.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const match = trimmed.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
    if (!match) continue;
    const clean = match[1]
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/^\[[ xX]\]\s*/, "")
      .trim();
    if (
      clean.length < 6 ||
      clean.length > 140 ||
      /^generated by python/i.test(clean) ||
      /^total tracked tasks/i.test(clean)
    ) {
      continue;
    }
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(clean);
    }
    if (results.length >= 6) break;
  }
  return results;
}
