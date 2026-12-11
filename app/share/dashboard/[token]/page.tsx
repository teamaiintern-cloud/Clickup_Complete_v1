"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type SharedBucket = { key?: string; name?: string; count?: number; value?: number };

type SharedMetrics = {
  total: number;
  open: number;
  completed: number;
  overdue: number;
  timeTrackedMinutes: number;
  byStatus: SharedBucket[];
  byPriority: SharedBucket[];
  tasks: Array<{ id: string; name: string; status: string; priority: string; dueDate?: string | null }>;
};

type SharedDashboard = {
  id: string;
  title: string;
  updatedAt?: string;
  widgets: Array<{ id: string; kind: string; title: string }>;
  metrics?: SharedMetrics;
};

const BAR_COLORS = ["#5F55EE", "#10B981", "#F59E0B", "#EF4444", "#0EA5E9", "#EC4899"];

function fmtStatus(s: string | undefined | null) {
  return String(s || "todo").replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function SharedDashboardPage() {
  const params = useParams();
  const token = typeof params.token === "string" ? params.token : "";
  const [dash, setDash] = useState<SharedDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    const supabase = createClient();
    void (async () => {
      try {
        const { data } = await supabase.rpc("read_shared_dashboard", { p_token: token });
        setDash((data as SharedDashboard | null) ?? null);
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-cu-page text-xs text-cu-text-muted">
        Loading shared dashboard…
      </main>
    );
  }

  if (!dash) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-cu-page p-6 text-center text-cu-text">
        <h1 className="text-base font-semibold">Shared dashboard unavailable</h1>
        <p className="mt-1 text-xs text-cu-text-muted">This public link is disabled or invalid.</p>
      </main>
    );
  }

  const m: SharedMetrics = dash.metrics ?? {
    total: 0,
    open: 0,
    completed: 0,
    overdue: 0,
    timeTrackedMinutes: 0,
    byStatus: [],
    byPriority: [],
    tasks: [],
  };
  const completionPct = m.total > 0 ? Math.round((m.completed / m.total) * 100) : 0;

  return (
    <main data-testid="public-dashboard-view" className="min-h-screen bg-cu-page text-cu-text">
      <header className="flex h-12 items-center justify-between border-b border-cu-border bg-cu-surface px-5">
        <div className="flex items-center gap-2">
          <span className="rounded bg-cu-accent-soft px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
            Public Dashboard
          </span>
          <h1 className="text-sm font-semibold">{dash.title}</h1>
        </div>
        <span className="text-xs text-cu-text-muted">
          {dash.widgets.length} cards · {m.total} tasks
        </span>
      </header>

      <div className="mx-auto max-w-6xl space-y-5 p-5">
        {/* Live Workspace Summary Strip */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-cu-border bg-cu-surface p-4">
            <p className="text-[11px] font-medium text-cu-text-muted">Open Tasks</p>
            <p className="mt-1 text-2xl font-bold text-cu-text">{m.open}</p>
            <p className="text-[11px] text-cu-text-muted">of {m.total} total</p>
          </div>
          <div className="rounded-xl border border-cu-border bg-cu-surface p-4">
            <p className="text-[11px] font-medium text-cu-text-muted">Completed</p>
            <p className="mt-1 text-2xl font-bold text-emerald-500">{m.completed}</p>
            <p className="text-[11px] text-cu-text-muted">{completionPct}% completion</p>
          </div>
          <div className="rounded-xl border border-cu-border bg-cu-surface p-4">
            <p className="text-[11px] font-medium text-cu-text-muted">Overdue</p>
            <p className="mt-1 text-2xl font-bold text-red-500">{m.overdue}</p>
            <p className="text-[11px] text-cu-text-muted">Past due date</p>
          </div>
          <div className="rounded-xl border border-cu-border bg-cu-surface p-4">
            <p className="text-[11px] font-medium text-cu-text-muted">Time Tracked</p>
            <p className="mt-1 text-2xl font-bold text-cu-accent-text">
              {(m.timeTrackedMinutes / 60).toFixed(1)}h
            </p>
            <p className="text-[11px] text-cu-text-muted">{m.timeTrackedMinutes} mins</p>
          </div>
        </section>

        {/* Dashboard Cards Rendered with Live Data */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {dash.widgets.map((w) => {
            const k = w.kind;
            return (
              <article
                key={w.id}
                data-testid="public-dashboard-card"
                className="flex flex-col rounded-xl border border-cu-border bg-cu-surface p-4 shadow-cu-1"
              >
                <h2 className="mb-3 border-b border-cu-border pb-2 text-xs font-semibold text-cu-text">
                  {w.title}
                </h2>
                {k === "calculation" ? (
                  <div>
                    <div className="text-3xl font-bold text-cu-text">{m.open}</div>
                    <p className="mt-1 text-xs text-cu-text-muted">Open tasks out of {m.total}</p>
                  </div>
                ) : k === "calc_completed" ? (
                  <div>
                    <div className="text-3xl font-bold text-emerald-500">{m.completed}</div>
                    <p className="mt-1 text-xs text-cu-text-muted">Completed tasks</p>
                  </div>
                ) : k === "calc_overdue" ? (
                  <div>
                    <div className="text-3xl font-bold text-red-500">{m.overdue}</div>
                    <p className="mt-1 text-xs text-cu-text-muted">Past due date</p>
                  </div>
                ) : k === "battery" ? (
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between">
                      <span className="text-2xl font-bold">{completionPct}%</span>
                      <span className="text-xs text-cu-text-muted">
                        {m.completed} / {m.total}
                      </span>
                    </div>
                    <div className="h-4 w-full overflow-hidden rounded-md bg-cu-hover">
                      <div className="h-full bg-emerald-500" style={{ width: `${completionPct}%` }} />
                    </div>
                  </div>
                ) : k === "priority" || k === "pie_priority" ? (
                  <div className="space-y-2 text-xs">
                    {(m.byPriority ?? []).length === 0 ? (
                      <p className="text-cu-text-muted">No priority data.</p>
                    ) : (
                      m.byPriority.map((item, idx) => {
                        const label = item.key ?? item.name ?? "none";
                        const count = Number(item.count ?? item.value ?? 0);
                        return (
                          <div key={`${label}-${idx}`} className="space-y-1">
                            <div className="flex justify-between capitalize">
                              <span>{label}</span>
                              <span className="font-semibold">{count}</span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-cu-hover overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.round((count / Math.max(1, m.total)) * 100)}%`,
                                  backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                                }}
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                ) : k === "task_list" ? (
                  <ul className="divide-y divide-cu-border text-xs">
                    {(m.tasks ?? []).slice(0, 8).map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="truncate font-medium text-cu-text">{t.name}</span>
                        <span className="shrink-0 rounded bg-cu-hover px-1.5 py-0.5 text-[10px] text-cu-text-muted">
                          {fmtStatus(t.status)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="space-y-2 text-xs">
                    {(m.byStatus ?? []).length === 0 ? (
                      <p className="text-cu-text-muted">No task data yet.</p>
                    ) : (
                      m.byStatus.map((item, idx) => {
                        const label = item.key ?? item.name ?? "todo";
                        const count = Number(item.count ?? item.value ?? 0);
                        return (
                          <div key={`${label}-${idx}`} className="space-y-1">
                            <div className="flex justify-between">
                              <span>{fmtStatus(label)}</span>
                              <span className="font-semibold">{count}</span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-cu-hover overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.round((count / Math.max(1, m.total)) * 100)}%`,
                                  backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                                }}
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </main>
  );
}
