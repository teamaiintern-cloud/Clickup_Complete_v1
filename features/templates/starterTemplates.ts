/**
 * Starter Task Templates & Types (`features/templates/starterTemplates.ts`)
 * -------------------------------------------------------------------------
 * Provides 8 high-utility, ready-to-use ClickUp task templates plus clean
 * types for custom templates stored in `public.task_templates`.
 */

export type TemplateCategory =
  | "All"
  | "Engineering & Bugs"
  | "Product & Sprints"
  | "Marketing & Content"
  | "Operations & HR"
  | "Client Delivery"
  | "My Custom Templates";

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  "All",
  "Engineering & Bugs",
  "Product & Sprints",
  "Marketing & Content",
  "Operations & HR",
  "Client Delivery",
  "My Custom Templates",
];

export interface TaskTemplatePayload {
  taskName: string;
  details: string;
  status: "todo" | "in_progress" | "completed";
  priority: "urgent" | "high" | "normal" | "low";
  timeEstimateMinutes: number | null;
  tags: string[];
  subtasks: string[];
  checklistName?: string;
  checklistItems: string[];
}

export interface UnifiedTaskTemplate {
  id: string;
  isStarter: boolean;
  name: string;
  description: string;
  category: Exclude<TemplateCategory, "All" | "My Custom Templates"> | string;
  icon: string;
  accentColor: string;
  isWorkspaceShared: boolean;
  createdBy?: string;
  payload: TaskTemplatePayload;
}

export const STARTER_TASK_TEMPLATES: UnifiedTaskTemplate[] = [
  {
    id: "starter-bug-report",
    isStarter: true,
    name: "Bug Report & Triage",
    description:
      "Structured bug ticket with reproduction checklist, root-cause investigation, fix & QA verification subtasks.",
    category: "Engineering & Bugs",
    icon: "bug",
    accentColor: "#f43f5e",
    isWorkspaceShared: true,
    payload: {
      taskName: "Bug: [Short issue summary]",
      details:
        "## Summary\nDescribe the unexpected behavior clearly.\n\n## Expected Behavior\nWhat should happen instead?\n\n## Environment\nBrowser, OS, and environment details.",
      status: "todo",
      priority: "high",
      timeEstimateMinutes: 60,
      tags: ["Bug", "Triage"],
      subtasks: [
        "Reproduce issue locally",
        "Identify root cause",
        "Implement fix & unit test",
        "QA verify in staging",
      ],
      checklistName: "Triage Checklist",
      checklistItems: [
        "Steps to reproduce documented",
        "Console & server logs attached",
        "Environment & version checked",
      ],
    },
  },
  {
    id: "starter-feature-prd",
    isStarter: true,
    name: "Feature Specification (PRD)",
    description:
      "End-to-end product spec workflow covering problem discovery, UX wireframes, API contract, and engineering review.",
    category: "Product & Sprints",
    icon: "file-text",
    accentColor: "#7b68ee",
    isWorkspaceShared: true,
    payload: {
      taskName: "PRD: New Feature Specification",
      details:
        "## Problem Statement\nWhat user pain point are we solving?\n\n## Goals & Success Metrics\nDefine measurable launch targets.\n\n## Scope & Non-Goals\nClarify v1 deliverables and follow-ups.",
      status: "todo",
      priority: "normal",
      timeEstimateMinutes: 240,
      tags: ["PRD", "Product"],
      subtasks: [
        "Draft problem statement & user stories",
        "Create UX wireframes & flow diagrams",
        "Define API contract & schema impact",
        "Complete engineering & design review",
      ],
      checklistName: "PRD Sign-Off",
      checklistItems: [
        "Stakeholder alignment confirmed",
        "Edge cases & permissions reviewed",
        "Launch metrics instrumented",
      ],
    },
  },
  {
    id: "starter-sprint-task",
    isStarter: true,
    name: "Sprint Task Standard",
    description:
      "Clean engineering sprint ticket with built-in definition-of-done checklist for code review, tests, and docs.",
    category: "Product & Sprints",
    icon: "zap",
    accentColor: "#4f46e5",
    isWorkspaceShared: true,
    payload: {
      taskName: "Sprint Deliverable",
      details:
        "## Objective\nDescribe the deliverable and user outcome.\n\n## Acceptance Criteria\n- Criterion 1\n- Criterion 2",
      status: "todo",
      priority: "normal",
      timeEstimateMinutes: 120,
      tags: ["Sprint", "Engineering"],
      subtasks: [],
      checklistName: "Definition of Done",
      checklistItems: [
        "Acceptance criteria met",
        "Peer code review approved",
        "Automated tests passing",
        "Documentation updated",
      ],
    },
  },
  {
    id: "starter-qa-release",
    isStarter: true,
    name: "QA Release Checklist",
    description:
      "High-rigor release verification template with smoke testing, regression sweeps, and production sign-off.",
    category: "Engineering & Bugs",
    icon: "shield",
    accentColor: "#f59e0b",
    isWorkspaceShared: true,
    payload: {
      taskName: "Release QA Verification",
      details:
        "## Release Scope\nSummarize included PRs, migrations, and feature flags.\n\n## Rollback Plan\nDocument quick rollback steps if regressions occur.",
      status: "todo",
      priority: "urgent",
      timeEstimateMinutes: 120,
      tags: ["Release", "QA"],
      subtasks: [
        "Execute critical-path smoke test",
        "Run full regression pass",
        "Collect final release sign-off",
      ],
      checklistName: "Release Readiness",
      checklistItems: [
        "Database migrations verified",
        "Auth & RBAC permissions spot-checked",
        "Light & Dark mode UI verified",
        "Performance & bundle budget green",
        "Release notes published",
      ],
    },
  },
  {
    id: "starter-client-onboarding",
    isStarter: true,
    name: "Client Onboarding Workflow",
    description:
      "Repeatable onboarding playbook from kickoff call and workspace setup to access provisioning and first milestone.",
    category: "Client Delivery",
    icon: "users",
    accentColor: "#10b981",
    isWorkspaceShared: true,
    payload: {
      taskName: "Client Onboarding: New Account",
      details:
        "## Client Overview\nPrimary contacts, goals, and target launch timeline.\n\n## Success Criteria\nWhat defines a smooth first 30 days?",
      status: "todo",
      priority: "high",
      timeEstimateMinutes: 180,
      tags: ["Client", "Onboarding"],
      subtasks: [
        "Schedule & host kickoff call",
        "Configure dedicated workspace & spaces",
        "Provision member access & roles",
        "Deliver & review first milestone",
      ],
      checklistName: "Onboarding Handover",
      checklistItems: [
        "Welcome packet sent",
        "Shared channel & meeting cadence set",
        "Billing / plan tier confirmed",
      ],
    },
  },
  {
    id: "starter-campaign-launch",
    isStarter: true,
    name: "Content & Campaign Launch",
    description:
      "Coordinate copywriting, visual assets, stakeholder review, and channel publishing in a single campaign task.",
    category: "Marketing & Content",
    icon: "megaphone",
    accentColor: "#ec4899",
    isWorkspaceShared: true,
    payload: {
      taskName: "Campaign Launch",
      details:
        "## Campaign Goal\nTarget audience, key message, and conversion goal.\n\n## Distribution Channels\nWeb, newsletter, social, and in-app announcements.",
      status: "todo",
      priority: "normal",
      timeEstimateMinutes: 120,
      tags: ["Marketing", "Launch"],
      subtasks: [
        "Draft campaign copy & headlines",
        "Produce visual & social design assets",
        "Complete brand & legal review",
        "Schedule & publish across channels",
      ],
      checklistName: "Pre-Publish Check",
      checklistItems: [
        "Links & UTM tracking verified",
        "Visual contrast checked on mobile & desktop",
        "Analytics dashboard configured",
      ],
    },
  },
  {
    id: "starter-incident-postmortem",
    isStarter: true,
    name: "Incident Postmortem",
    description:
      "Blameless incident review capturing timeline, root cause analysis, and concrete preventive engineering actions.",
    category: "Operations & HR",
    icon: "alert-triangle",
    accentColor: "#ef4444",
    isWorkspaceShared: true,
    payload: {
      taskName: "Postmortem: Service Incident Review",
      details:
        "## Impact Summary\nAffected services, duration, and user impact.\n\n## Root Cause\nTechnical explanation of what failed and why.\n\n## Lessons Learned\nWhat went well and what we will harden.",
      status: "todo",
      priority: "urgent",
      timeEstimateMinutes: 90,
      tags: ["Incident", "Postmortem"],
      subtasks: [
        "Compile accurate incident timeline",
        "Complete root cause analysis (5 Whys)",
        "Create & assign preventive follow-up tasks",
      ],
      checklistName: "Postmortem Review",
      checklistItems: [
        "Monitoring & alert gap identified",
        "Runbook updated",
        "Team review meeting held",
      ],
    },
  },
  {
    id: "starter-meeting-followup",
    isStarter: true,
    name: "Meeting Follow-Up & Action Tracker",
    description:
      "Keep meetings actionable by capturing decisions, assigned owners, and follow-up deadlines right after the call.",
    category: "Operations & HR",
    icon: "calendar",
    accentColor: "#0ea5e9",
    isWorkspaceShared: true,
    payload: {
      taskName: "Meeting Follow-Up & Action Items",
      details:
        "## Key Decisions\nSummarize agreements reached during the call.\n\n## Open Questions\nList items needing async follow-up.",
      status: "todo",
      priority: "normal",
      timeEstimateMinutes: 30,
      tags: ["Meeting", "Follow-Up"],
      subtasks: [],
      checklistName: "Follow-Up Steps",
      checklistItems: [
        "Meeting notes shared with attendees",
        "Action item owners assigned",
        "Target deadlines set on all follow-ups",
      ],
    },
  },
];

export function normalizeTemplatePayload(raw: Record<string, unknown>, fallbackName = "Untitled Task"): TaskTemplatePayload {
  const statusRaw = String(raw.status ?? "todo").toLowerCase();
  const status: TaskTemplatePayload["status"] =
    statusRaw === "in_progress" || statusRaw === "completed" ? statusRaw : "todo";
  const prioRaw = String(raw.priority ?? "normal").toLowerCase();
  const priority: TaskTemplatePayload["priority"] =
    prioRaw === "urgent" || prioRaw === "high" || prioRaw === "low" ? prioRaw : "normal";
  const est = Number(raw.timeEstimateMinutes ?? raw.time_estimate_minutes ?? 0);
  return {
    taskName: String(raw.taskName ?? raw.task_name ?? raw.name ?? fallbackName),
    details: String(raw.details ?? raw.description ?? ""),
    status,
    priority,
    timeEstimateMinutes: Number.isFinite(est) && est > 0 ? Math.round(est) : null,
    tags: Array.isArray(raw.tags) ? raw.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    subtasks: Array.isArray(raw.subtasks) ? raw.subtasks.map((s) => String(s).trim()).filter(Boolean) : [],
    checklistName: raw.checklistName ? String(raw.checklistName) : "Checklist",
    checklistItems: Array.isArray(raw.checklistItems)
      ? raw.checklistItems.map((c) => String(c).trim()).filter(Boolean)
      : [],
  };
}
