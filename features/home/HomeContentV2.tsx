"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  FileText,
  Flame,
  Plus,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import HomeBoard from "@/features/home/HomeBoard";
import { useUserProfile } from "@/hooks/useUserProfile";
import useGetCurrentWorkspace from "@/hooks/useGetCurrentWorkspace";
import { listMyWork } from "@/lib/supabase/homeCards";
import { listPersonalPriorities } from "@/lib/supabase/productivity";

function getTimeOfDayGreeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default function HomeContentV2() {
  const params = useParams();
  const { workspaceId: activeWorkspaceId } = useGetCurrentWorkspace();
  const workspaceId = (typeof params?.id === "string" && params.id) || activeWorkspaceId || "";
  const { userData, loading } = useUserProfile();
  const userName = userData?.signUpFullName || "";
  const firstName = userName.split(" ")[0] || "there";
  const [greeting, setGreeting] = useState("Good evening");
  const [formattedDate, setFormattedDate] = useState("");
  const [manageOpen, setManageOpen] = useState(false);

  const work = useQuery({
    queryKey: ["myWork", workspaceId],
    queryFn: () => listMyWork(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const priorities = useQuery({
    queryKey: ["personalPriorities", workspaceId],
    queryFn: () => listPersonalPriorities(workspaceId),
    enabled: Boolean(workspaceId),
  });

  useEffect(() => {
    const now = new Date();
    setGreeting(getTimeOfDayGreeting(now.getHours()));
    setFormattedDate(
      now.toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
      })
    );
  }, []);

  const dueTodayCount = work.data?.today.length ?? 0;
  const overdueCount = work.data?.overdue.length ?? 0;
  const doneCount = work.data?.done.length ?? 0;
  const lineupCount = priorities.data?.length ?? 0;

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 p-4 sm:p-6">
      {/* Executive Hero Header */}
      <div className="rounded-2xl border border-cu-border bg-gradient-to-br from-cu-surface/90 via-cu-page to-cu-accent-soft/25 p-5 shadow-[0_1px_4px_rgba(15,23,42,0.04)] dark:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            {formattedDate && (
              <p className="text-[11px] font-semibold uppercase tracking-wider text-cu-accent-text">
                {formattedDate}
              </p>
            )}
            <h1 className="font-sans text-xl font-bold tracking-tight text-cu-text sm:text-2xl">
              {loading ? (
                <span className="inline-block h-7 w-52 animate-pulse rounded-md bg-cu-hover align-middle" />
              ) : (
                `${greeting}, ${firstName}`
              )}
            </h1>
            <p className="text-xs text-cu-text-muted">
              Your personal command center for priorities, schedules, and workspace momentum.
            </p>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("cu:quick-create", { detail: "Task" }))
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cu-accent px-3 text-xs font-semibold text-white shadow-cu-1 hover:bg-cu-accent-hover transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              New Task
            </button>
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("cu:quick-create", { detail: "Doc" }))
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-page px-3 text-xs font-medium text-cu-text hover:bg-cu-hover transition-colors"
            >
              <FileText className="h-3.5 w-3.5 text-cu-text-secondary" />
              New Doc
            </button>
            {workspaceId && (
              <Link
                href={`/${workspaceId}/ai`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-page px-3 text-xs font-medium text-cu-text hover:border-cu-accent hover:text-cu-accent-text transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5 text-cu-accent-text" />
                Ask AI
              </Link>
            )}
            <button
              type="button"
              data-testid="home-manage-cards-btn"
              onClick={() => setManageOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-cu-border bg-cu-surface px-3 text-xs font-medium text-cu-text hover:bg-cu-hover transition-colors"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-cu-text-secondary" />
              Manage Cards
            </button>
          </div>
        </div>

        {/* Live Quick Stats Strip */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Link
            href={workspaceId ? `/${workspaceId}/my-tasks` : "#"}
            className="flex items-center gap-3 rounded-xl border border-cu-border bg-cu-page/90 px-3.5 py-2.5 hover:border-cu-accent/60 transition-colors"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cu-accent-soft text-cu-accent-text">
              <CalendarCheck2 className="h-4 w-4" />
            </span>
            <div>
              <p className="text-base font-bold leading-tight text-cu-text">{dueTodayCount}</p>
              <p className="text-[11px] text-cu-text-muted">Due Today</p>
            </div>
          </Link>

          <Link
            href={workspaceId ? `/${workspaceId}/my-tasks` : "#"}
            className="flex items-center gap-3 rounded-xl border border-cu-border bg-cu-page/90 px-3.5 py-2.5 hover:border-red-500/50 transition-colors"
          >
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                overdueCount > 0
                  ? "bg-red-500/15 text-red-600 dark:text-red-400"
                  : "bg-cu-surface text-cu-text-muted"
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div>
              <p className="text-base font-bold leading-tight text-cu-text">{overdueCount}</p>
              <p className="text-[11px] text-cu-text-muted">Overdue</p>
            </div>
          </Link>

          <Link
            href={workspaceId ? `/${workspaceId}/my-tasks` : "#"}
            className="flex items-center gap-3 rounded-xl border border-cu-border bg-cu-page/90 px-3.5 py-2.5 hover:border-emerald-500/50 transition-colors"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </span>
            <div>
              <p className="text-base font-bold leading-tight text-cu-text">{doneCount}</p>
              <p className="text-[11px] text-cu-text-muted">Completed</p>
            </div>
          </Link>

          <Link
            href={workspaceId ? `/${workspaceId}/my-tasks` : "#"}
            className="flex items-center gap-3 rounded-xl border border-cu-border bg-cu-page/90 px-3.5 py-2.5 hover:border-amber-500/50 transition-colors"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Flame className="h-4 w-4" />
            </span>
            <div>
              <p className="text-base font-bold leading-tight text-cu-text">{lineupCount}</p>
              <p className="text-[11px] text-cu-text-muted">In LineUp</p>
            </div>
          </Link>
        </div>
      </div>

      <HomeBoard manageOpen={manageOpen} onManageOpenChange={setManageOpen} />
    </div>
  );
}
