"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  buildConnectorSvgPath,
  resolveConnectorPoints,
  type WhiteboardItem,
  type WhiteboardItemStyle,
  type WhiteboardPoint,
} from "@/lib/whiteboards/canvas";

function buildFreehandPath(points: WhiteboardPoint[]): string {
  if (!points || points.length < 2) return "";
  return points
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`)
    .join(" ");
}

type RawSharedItem = WhiteboardItem & {
  meta?: { style?: WhiteboardItemStyle };
};

type SharedWhiteboard = {
  id: string;
  title: string;
  updatedAt?: string;
  items: RawSharedItem[];
};

export default function SharedWhiteboardPage() {
  const params = useParams();
  const token = typeof params.token === "string" ? params.token : "";
  const [board, setBoard] = useState<SharedWhiteboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    const supabase = createClient();
    void (async () => {
      try {
        const { data } = await supabase.rpc("read_shared_whiteboard", { p_token: token });
        if (data && typeof data === "object") {
          const raw = data as SharedWhiteboard;
          setBoard({
            ...raw,
            items: (raw.items ?? []).map((item) => ({
              ...item,
              style: item.style ?? item.meta?.style ?? {},
            })),
          });
        } else {
          setBoard(null);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const itemsById = useMemo(
    () => new Map((board?.items ?? []).map((item) => [item.id, item])),
    [board]
  );

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-cu-page text-xs text-cu-text-muted">
        Loading shared whiteboard…
      </main>
    );
  }

  if (!board) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-cu-page p-6 text-center text-cu-text">
        <h1 className="text-base font-semibold">Shared whiteboard unavailable</h1>
        <p className="mt-1 text-xs text-cu-text-muted">
          This public whiteboard link is disabled or invalid.
        </p>
      </main>
    );
  }

  const connectors = board.items.filter((i) => i.kind === "connector");
  const freehands = board.items.filter((i) => i.kind === "freehand" || i.kind === "highlighter");
  const nodes = board.items.filter(
    (i) => i.kind !== "connector" && i.kind !== "freehand" && i.kind !== "highlighter"
  );

  return (
    <main
      data-testid="public-whiteboard-view"
      className="flex min-h-screen flex-col bg-cu-page text-cu-text"
    >
      <header className="flex h-12 items-center justify-between border-b border-cu-border bg-cu-surface px-4">
        <div className="flex items-center gap-2">
          <span className="rounded bg-cu-accent/15 px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
            Public View
          </span>
          <h1 className="text-sm font-semibold">{board.title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-md border border-cu-border bg-cu-page px-1.5 py-0.5 text-xs">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.3, Math.round((z - 0.15) * 100) / 100))}
              className="rounded p-1 hover:bg-cu-hover"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="min-w-[40px] text-center text-[11px]">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
              className="rounded p-1 hover:bg-cu-hover"
            >
              <Plus className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label="Reset zoom"
              onClick={() => setZoom(1)}
              className="rounded p-1 hover:bg-cu-hover"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
          <span className="text-xs text-cu-text-muted">{board.items.length} elements</span>
        </div>
      </header>
      <div
        className="relative flex-1 overflow-auto"
        style={{
          backgroundImage: "radial-gradient(var(--cu-border-strong) 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
      >
        <div
          className="relative min-h-[760px] min-w-[1200px] origin-top-left"
          style={{ transform: `scale(${zoom})` }}
        >
          <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
            <defs>
              <marker id="pub-arrow-end" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto">
                <path d="M0,0 L8,3 L0,6 Z" fill="#5F55EE" />
              </marker>
            </defs>
            {connectors.map((c) => {
              const pts = resolveConnectorPoints(c, itemsById);
              if (!pts) return null;
              const d = buildConnectorSvgPath(pts, c.style?.connectorStyle ?? "straight");
              const dash =
                c.style?.strokeStyle === "dashed"
                  ? "6 4"
                  : c.style?.strokeStyle === "dotted"
                    ? "2 4"
                    : undefined;
              return (
                <g key={c.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={c.color || "#5F55EE"}
                    strokeWidth={c.style?.strokeWidth ?? 2}
                    strokeDasharray={dash}
                    markerEnd={c.style?.arrowEnd === false ? undefined : "url(#pub-arrow-end)"}
                  />
                  {c.style?.connectorLabel ? (
                    <g transform={`translate(${pts.mx}, ${pts.my})`}>
                      <rect x={-38} y={-10} width={76} height={20} rx={6} fill="var(--cu-elevated)" stroke="var(--cu-border)" />
                      <text textAnchor="middle" dominantBaseline="central" fontSize={10} fill="var(--cu-text)">
                        {c.style.connectorLabel}
                      </text>
                    </g>
                  ) : null}
                </g>
              );
            })}
            {freehands.map((f) => (
              <path
                key={f.id}
                d={buildFreehandPath(f.points ?? [])}
                fill="none"
                stroke={f.color || "#5F55EE"}
                strokeWidth={f.kind === "highlighter" ? 14 : f.style?.strokeWidth ?? 3}
                strokeOpacity={f.kind === "highlighter" ? 0.35 : 1}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </svg>
          {nodes.map((item) => {
            const isDiamond = item.kind === "diamond";
            return (
              <div
                key={item.id}
                data-testid="public-wb-item"
                style={{
                  left: item.x,
                  top: item.y,
                  width: item.width,
                  height: item.height,
                  backgroundColor:
                    item.kind === "frame"
                      ? "var(--cu-frame-surface)"
                      : item.kind === "text"
                        ? "transparent"
                        : item.color,
                  transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
                  clipPath: isDiamond ? "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)" : undefined,
                }}
                className={`absolute flex items-center justify-center rounded-lg border p-2.5 text-xs ${
                  item.kind === "frame"
                    ? "items-start justify-start border-dashed border-cu-border font-semibold text-cu-text-secondary"
                    : item.kind === "text"
                      ? "border-transparent text-cu-text"
                      : item.kind === "ellipse" || item.kind === "pill"
                        ? "rounded-full border-cu-border text-slate-900 shadow-sm"
                        : "border-cu-border text-slate-900 shadow-sm"
                }`}
              >
                {item.kind === "image" && item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.textContent || "Whiteboard image"}
                    className="h-full w-full rounded object-contain"
                  />
                ) : (
                  <span
                    className="whitespace-pre-wrap text-center"
                    style={{
                      fontWeight: item.style?.bold ? 700 : undefined,
                      fontStyle: item.style?.italic ? "italic" : undefined,
                      textDecoration: item.style?.underline ? "underline" : undefined,
                    }}
                  >
                    {item.textContent}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
