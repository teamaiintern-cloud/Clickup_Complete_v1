"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

interface CardContainerProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  iconBg?: string;
  badge?: number | string;
  headerAction?: React.ReactNode;
  NumberIcons?: number;
  children: React.ReactNode;
  height?: string;
  compact?: boolean;
}

export default function CardContainer({
  title,
  subtitle,
  icon,
  iconBg = "bg-cu-accent-soft text-cu-accent-text",
  badge,
  headerAction,
  children,
  height = "320px",
  compact = false,
}: CardContainerProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div
      style={{ minHeight: collapsed ? "auto" : compact ? "240px" : height }}
      className="flex flex-col rounded-2xl border border-cu-border bg-cu-page shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-cu-border-strong hover:shadow-[0_4px_14px_rgba(15,23,42,0.06)] dark:shadow-none overflow-hidden group transition-all duration-150"
    >
      <div
        className={`flex items-center justify-between gap-2 border-b border-cu-border/70 bg-cu-surface/40 ${
          compact ? "px-3.5 py-2" : "px-4 py-3"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {icon ? (
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${iconBg}`}
            >
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate font-sans text-[13.5px] font-semibold tracking-tight text-cu-text">
                {title}
              </h2>
              {badge !== undefined && badge !== null ? (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-cu-surface px-1.5 text-[10px] font-semibold text-cu-text-secondary border border-cu-border">
                  {badge}
                </span>
              ) : null}
            </div>
            {subtitle ? (
              <p className="truncate text-[11px] text-cu-text-muted">{subtitle}</p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 pr-14 sm:pr-16">
          {headerAction}
          <button
            type="button"
            aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
            onClick={() => setCollapsed((v) => !v)}
            className="flex h-6 w-6 items-center justify-center rounded-md text-cu-text-muted hover:bg-cu-hover hover:text-cu-text transition-colors"
          >
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
      {!collapsed && <div className="flex w-full flex-1 flex-col">{children}</div>}
    </div>
  );
}
