"use client";
import React, { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

interface CardContainerProps {
  title: string;
  NumberIcons?: number;
  children: React.ReactNode;
  height: string;
}

export default function CardContainer({
  title,
  children,
  height,
}: CardContainerProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div
      style={{ minHeight: collapsed ? "auto" : height }}
      className="flex flex-col border border-cu-border bg-cu-page rounded-xl hover:border-cu-border-strong shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden group transition-colors"
    >
      <div className="flex items-center justify-between py-2.5 px-4 border-b border-cu-border/70 font-sans font-semibold text-sm text-cu-text">
        <div className="flex items-center gap-2">
          <span>{title}</span>
        </div>
        <button
          type="button"
          aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
          onClick={() => setCollapsed((v) => !v)}
          className="flex justify-center items-center w-6 h-6 rounded-md hover:bg-cu-hover text-cu-text-muted hover:text-cu-text transition-colors"
        >
          {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>
      </div>
      {!collapsed && <div className="w-full flex-1">{children}</div>}
    </div>
  );
}
