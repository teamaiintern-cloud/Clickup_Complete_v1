"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  FolderKanban,
  LayoutGrid,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Workflow,
} from "lucide-react";
import { toast } from "sonner";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { useGetWorkspaceById } from "@/hooks/useGetWorkspaceById";
import { HubFrame } from "@/features/suite/HubFrame";

export type UpgradePlanTier = {
  id: "free";
  name: string;
  tagline: string;
  price: string;
  cadence: string;
  selectable: boolean;
  badge: string;
  highlights: string[];
};

export const UPGRADE_PLANS: UpgradePlanTier[] = [
  {
    id: "free",
    name: "Free Forever",
    tagline:
      "Every workspace module, task view, collaboration hub, automation engine, and ClickUp Brain AI capability — unlocked at $0 forever.",
    price: "$0",
    cadence: "per member / forever",
    selectable: true,
    badge: "Active Plan",
    highlights: [
      "Unlimited Workspaces, Spaces, Folders, Lists, Tasks, Subtasks & Checklists",
      "All 8 Task Views (List, Board, Calendar, Gantt, Table, Timeline, Workload, Team)",
      "ClickUp Brain AI (TypeScript LangGraph Agents, Vector RAG, Short & Long-Term Memory)",
      "Real-Time Channels, DMs, Collaborative TipTap + Yjs Docs & Enterprise Whiteboards",
      "12-Column Dashboards, Goals, Sprints, Forms, Timesheets, Planner, Mind Maps & Sheets",
      "Visual Multi-Action Automations & 3-Tier RBAC (Owner / Admin / Employee) with RLS",
    ],
  },
];

export const INCLUDED_SERVICES = [
  {
    title: "Workspace Hierarchy & Unlimited Tasks",
    description:
      "Organize unlimited Workspaces, Spaces, nested Folders, Lists, Subtasks, Checklists, Dependencies, Custom Fields, Time Estimates, and reusable Task Templates.",
    icon: FolderKanban,
    accent: "text-violet-600 dark:text-violet-400 bg-violet-500/12",
    hrefSuffix: "/all-tasks",
  },
  {
    title: "All 8 Task Views & Protected Views",
    description:
      "Switch seamlessly across List, Board, Calendar, Gantt (with baselines & critical path), Table, Timeline, Workload, and Team views with saved filters and view locks.",
    icon: LayoutGrid,
    accent: "text-indigo-600 dark:text-indigo-400 bg-indigo-500/12",
    hrefSuffix: "/my-tasks",
  },
  {
    title: "ClickUp Brain AI & LangGraph Multi-Agent Suite",
    description:
      "Real-time streaming conversational chatbot backed by Supabase pgvector RAG, Short & Long-Term Memory, Task/Whiteboard/Dashboard Agents, and AI Skills Studio.",
    icon: Bot,
    accent: "text-fuchsia-600 dark:text-fuchsia-400 bg-fuchsia-500/12",
    hrefSuffix: "/ai",
  },
  {
    title: "Real-Time Collaboration & Whiteboards",
    description:
      "Collaborate live with 2-way Channels & Direct Messages, TipTap + Yjs CRDT Docs, interactive infinite Whiteboards with magnetic smart connectors, Meetings & SyncUps.",
    icon: MessageSquare,
    accent: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/12",
    hrefSuffix: "/whiteboards",
  },
  {
    title: "Analytics & Productivity Suite",
    description:
      "Track progress with customizable Home Bento cards, 6-tab My Tasks, 12-column Dashboards with live charts, Goals, Sprints, Forms, Timesheets, Planner, Mind Maps & Sheets.",
    icon: BarChart3,
    accent: "text-sky-600 dark:text-sky-400 bg-sky-500/12",
    hrefSuffix: "/dashboards",
  },
  {
    title: "Automations & Enterprise Security",
    description:
      "Automate work with a visual When → If → Then multi-action engine, Dry-Run previews, expandable Activity Logs, 3-tier RBAC (Owner / Admin / Employee), and Postgres RLS.",
    icon: Workflow,
    accent: "text-amber-600 dark:text-amber-400 bg-amber-500/12",
    hrefSuffix: "/automations",
  },
] as const;

export default function UpgradeHub() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { data: workspace } = useGetWorkspaceById(workspaceId);
  const [confirmed, setConfirmed] = useState(false);

  const freePlan = UPGRADE_PLANS[0];

  const handleConfirmFreePlan = () => {
    setConfirmed(true);
    toast.success("Your workspace is active on the Free Forever plan with all features unlocked.");
  };

  return (
    <HubFrame
      title="Free Forever Plan"
      subtitle="Everything in this workspace is included at $0 forever — no credit card, no paywalls, and no seat limits."
      actions={
        <span
          data-testid="current-plan-badge"
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Active Plan · Free Forever ($0/mo)
        </span>
      }
    >
      <div className="mx-auto max-w-5xl space-y-6 pb-10">
        {/* Focused Free Forever Hero Showcase */}
        <section
          data-testid="plan-card-free"
          className="relative overflow-hidden rounded-2xl border border-cu-accent/40 bg-gradient-to-br from-cu-surface via-cu-page to-cu-accent-soft/25 p-6 shadow-sm sm:p-8"
        >
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-cu-accent/30 bg-cu-accent-soft px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-cu-accent-text">
                <Sparkles className="h-3.5 w-3.5" />
                {workspace?.name ? `${workspace.name} · ` : ""}Free Forever
              </div>

              <h2 className="text-2xl font-extrabold tracking-tight text-cu-text sm:text-3xl">
                All ClickUp capabilities unlocked — $0 forever
              </h2>

              <p className="text-xs leading-relaxed text-cu-text-secondary sm:text-sm">
                {freePlan.tagline}
              </p>

              <ul className="grid gap-2 pt-2 text-xs text-cu-text-secondary sm:grid-cols-2">
                {freePlan.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Clean Free Forever Confirmation Card */}
            <div className="flex w-full shrink-0 flex-col justify-between rounded-2xl border border-cu-border bg-cu-page p-5 shadow-sm lg:w-72">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-cu-text-muted">
                    Current Plan
                  </span>
                  <ShieldCheck className="h-4 w-4 text-emerald-500" />
                </div>
                <div className="mt-3 flex items-baseline gap-1.5">
                  <span className="text-4xl font-extrabold tracking-tight text-cu-text">$0</span>
                  <span className="text-xs text-cu-text-muted">{freePlan.cadence}</span>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-cu-text-muted">
                  Zero billing cards required. Every member enjoys full access governed cleanly by your workspace RBAC roles.
                </p>
              </div>

              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  data-testid="plan-select-free"
                  onClick={handleConfirmFreePlan}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-cu-accent text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {confirmed ? "Confirmed — Free Forever Active" : "Active — Free Forever"}
                </button>
                {confirmed ? (
                  <p
                    data-testid="free-plan-confirmation"
                    className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2 text-center text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                  >
                    Your workspace is active on the Free Forever plan with all features unlocked.
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* Included Services & Capabilities Grid */}
        <section className="space-y-3">
          <div>
            <h3 className="text-sm font-bold text-cu-text">Everything Included in Your Workspace</h3>
            <p className="text-xs text-cu-text-muted">
              Jump directly into any of the full-featured services included on Free Forever.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {INCLUDED_SERVICES.map((service) => {
              const Icon = service.icon;
              const href = workspaceId ? `/${workspaceId}${service.hrefSuffix}` : "#";
              return (
                <Link
                  key={service.title}
                  href={href}
                  data-testid="included-service-card"
                  className="group flex flex-col justify-between rounded-2xl border border-cu-border bg-cu-surface p-5 transition-all hover:border-cu-accent/60 hover:bg-cu-page hover:shadow-sm"
                >
                  <div>
                    <span
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${service.accent}`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <h4 className="mt-3.5 text-sm font-bold text-cu-text group-hover:text-cu-accent-text">
                      {service.title}
                    </h4>
                    <p className="mt-1.5 text-xs leading-relaxed text-cu-text-secondary">
                      {service.description}
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1 text-[11px] font-semibold text-cu-accent-text">
                    Explore module →
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </HubFrame>
  );
}
