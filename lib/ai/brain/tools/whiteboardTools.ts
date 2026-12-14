/**
 * Direct In-Process ClickUp Whiteboard Tools (`lib/ai/brain/tools/whiteboardTools.ts`)
 * ====================================================================================
 *
 * Designs, upgrades, renames, and deletes real ClickUp Whiteboards directly through
 * Supabase + RBAC (zero HTTP loopback!), with automatic non-overlapping shape layout
 * and magnetic port-linked connectors (solid or dashed).
 */

import { hasWorkspacePermission } from "@/lib/permissions/rbac";
import { UUID_RE } from "@/lib/ai/toolAuth";
import type { BrainExecutionContext } from "../types";

export type DiagramNodeSpec = {
  key: string;
  kind: string;
  label: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  color?: string;
};

export type DiagramEdgeSpec = {
  fromKey?: string;
  toKey?: string;
  fromLabel?: string;
  toLabel?: string;
  label?: string;
  style?: "straight" | "elbow" | "curved";
  dashed?: boolean;
  fromPort?: "top" | "right" | "bottom" | "left" | "auto";
  toPort?: "top" | "right" | "bottom" | "left" | "auto";
  color?: string;
};

export type WhiteboardToolResult = {
  ok: boolean;
  code?: string;
  status?: number;
  error?: string;
  deleted?: boolean;
  removedNode?: string;
  whiteboard?: {
    id: string;
    title: string;
    nodeCount?: number;
    connectorCount?: number;
    href: string;
  };
};

const ALLOWED_NODE_KINDS = new Set([
  "rect", "rounded_rect", "ellipse", "diamond", "triangle", "hexagon",
  "pill", "star", "parallelogram", "cylinder", "callout", "sticky", "text", "frame",
]);

/** Pick semantic diagram shape & soft fill color based on component label. */
export function inferShapeKindAndColor(label: string): { kind: string; color: string } {
  const lower = label.toLowerCase();
  if (/(database|postgres|supabase|mysql|mongo|redis|cache|storage|bucket|s3)/.test(lower)) {
    return { kind: "cylinder", color: "#DBEAFE" };
  }
  if (/(decision|check|if |approved|\?|gate|review)/.test(lower)) {
    return { kind: "diamond", color: "#FEF3C7" };
  }
  if (/(start|end|done|launch|finish|user|client)/.test(lower)) {
    return { kind: "pill", color: "#DCFCE7" };
  }
  if (/(api|gateway|service|worker|engine|agent|broker|queue|balancer)/.test(lower)) {
    return { kind: "hexagon", color: "#EDE9FE" };
  }
  if (/(note|idea|retro|improve|went well|action item|sticky)/.test(lower)) {
    return { kind: "sticky", color: "#FEF08A" };
  }
  return { kind: "rounded_rect", color: "#EEF2FF" };
}

/** Generate clean, non-overlapping shapes, an enclosing frame, and port-linked arrows. */
export function buildDiagramLayout(params: {
  title: string;
  nodeLabels: string[];
  layout?: "horizontal" | "vertical" | "grid";
  connectNodes?: boolean;
}): { nodes: DiagramNodeSpec[]; edges: DiagramEdgeSpec[] } {
  const layout = params.layout ?? "horizontal";
  const connectNodes = params.connectNodes ?? layout !== "grid";
  const labels = params.nodeLabels.slice(0, 12);
  const nodes: DiagramNodeSpec[] = [];
  const edges: DiagramEdgeSpec[] = [];

  const w = 210;
  const h = 92;
  const gapX = 90;
  const gapY = 85;
  const startX = 120;
  const startY = 170;

  let maxRight = startX + w;
  let maxBottom = startY + h;

  labels.forEach((label, idx) => {
    const { kind, color } = inferShapeKindAndColor(label);
    let x = startX;
    let y = startY;
    if (layout === "vertical") {
      x = startX + 180;
      y = startY + idx * (h + gapY);
    } else if (layout === "grid") {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      x = startX + col * (w + gapX);
      y = startY + row * (h + gapY);
    } else {
      x = startX + idx * (w + gapX);
      y = startY;
    }
    maxRight = Math.max(maxRight, x + w);
    maxBottom = Math.max(maxBottom, y + h);
    nodes.push({ key: `n${idx}`, kind, label, x, y, width: w, height: h, color });
  });

  // Enclosing section frame placed behind shapes
  nodes.unshift({
    key: "frame_root",
    kind: "frame",
    label: params.title,
    x: startX - 48,
    y: startY - 64,
    width: Math.max(540, maxRight - startX + 96),
    height: Math.max(240, maxBottom - startY + 112),
    color: "#F8FAFC",
  });

  if (connectNodes && labels.length >= 2) {
    for (let i = 0; i < labels.length - 1; i += 1) {
      edges.push({
        fromKey: `n${i}`,
        toKey: `n${i + 1}`,
        style: layout === "vertical" ? "straight" : "elbow",
        fromPort: layout === "vertical" ? "bottom" : "right",
        toPort: layout === "vertical" ? "top" : "left",
        color: "#6366F1",
      });
    }
  }

  return { nodes, edges };
}

async function resolveBoard(
  ctx: BrainExecutionContext,
  opts: { whiteboardId?: string | null; title?: string | null; ignoreTitle?: boolean }
) {
  if (!ctx.supabase) return null;
  if (opts.whiteboardId && UUID_RE.test(opts.whiteboardId)) {
    const { data } = await ctx.supabase
      .from("whiteboards")
      .select("id, title, created_by")
      .eq("id", opts.whiteboardId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (data) return data;
  }
  let q = ctx.supabase
    .from("whiteboards")
    .select("id, title, created_by")
    .eq("workspace_id", ctx.workspaceId)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (opts.title && !opts.ignoreTitle) q = q.ilike("title", `%${opts.title.trim()}%`);
  const { data: rows } = await q;
  return rows?.[0] ?? null;
}

export async function createOrUpgradeWhiteboardTool(
  ctx: BrainExecutionContext,
  input: {
    action: "create_diagram" | "upgrade_board";
    whiteboardId?: string | null;
    title?: string | null;
    nodes: DiagramNodeSpec[];
    edges: DiagramEdgeSpec[];
  }
): Promise<WhiteboardToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  if (!hasWorkspacePermission(ctx.role, "docs_whiteboards.collaborate")) {
    return { ok: false, code: "FORBIDDEN_RBAC", status: 403, error: "Permission denied." };
  }

  let boardId = "";
  let boardTitle = String(input.title || "Workspace Architecture Diagram").trim().slice(0, 180);
  const existingNodesByLabel = new Map<string, { id: string; x: number; y: number; w: number; h: number }>();
  let maxBottomY = 160;

  if (input.action === "upgrade_board") {
    const existing = await resolveBoard(ctx, { whiteboardId: input.whiteboardId, title: input.title });
    if (!existing) return { ok: false, status: 404, error: "Whiteboard not found." };
    boardId = String(existing.id);
    boardTitle = String(existing.title);

    const { data: currentItems } = await ctx.supabase
      .from("whiteboard_items")
      .select("id, kind, text_content, x, y, width, height")
      .eq("whiteboard_id", boardId);
    for (const item of currentItems ?? []) {
      if (item.kind === "connector") continue;
      const box = {
        id: String(item.id),
        x: Number(item.x ?? 120),
        y: Number(item.y ?? 160),
        w: Number(item.width ?? 200),
        h: Number(item.height ?? 96),
      };
      const lbl = String(item.text_content ?? "").trim().toLowerCase();
      if (lbl && item.kind !== "frame") existingNodesByLabel.set(lbl, box);
      if (item.kind !== "frame") maxBottomY = Math.max(maxBottomY, box.y + box.h);
    }
  } else {
    const { data: created, error } = await ctx.supabase
      .from("whiteboards")
      .insert({
        workspace_id: ctx.workspaceId,
        created_by: ctx.userId,
        title: boardTitle,
        visibility: "public",
        viewport: { x: 60, y: 60, zoom: 1 },
      })
      .select("id, title")
      .single();
    if (error || !created) return { ok: false, error: error?.message || "Could not create whiteboard." };
    boardId = String(created.id);
    boardTitle = String(created.title);
  }

  const findExisting = (needle?: string) => {
    const clean = String(needle ?? "").trim().toLowerCase();
    if (!clean) return null;
    if (existingNodesByLabel.has(clean)) return existingNodesByLabel.get(clean)!;
    for (const [label, box] of existingNodesByLabel.entries()) {
      if (label.includes(clean) || clean.includes(label)) return box;
    }
    return null;
  };

  const keyToItemId = new Map<string, string>();
  const keyToBounds = new Map<string, { x: number; y: number; w: number; h: number }>();

  for (let i = 0; i < input.nodes.slice(0, 30).length; i += 1) {
    const node = input.nodes[i];
    const kind = ALLOWED_NODE_KINDS.has(node.kind) ? node.kind : "rounded_rect";
    const width = Number.isFinite(node.width) && (node.width ?? 0) >= 60 ? Math.round(node.width!) : kind === "frame" ? 860 : 210;
    const height = Number.isFinite(node.height) && (node.height ?? 0) >= 40 ? Math.round(node.height!) : kind === "frame" ? 360 : 96;

    let x = Number.isFinite(node.x) ? Math.round(node.x!) : 120 + i * 260;
    let y = Number.isFinite(node.y) ? Math.round(node.y!) : 180;
    if (input.action === "upgrade_board" && !Number.isFinite(node.x)) {
      const linked = input.edges.find((e) => (e.toKey === node.key && e.fromLabel) || (e.fromKey === node.key && e.toLabel));
      const anchor = linked ? findExisting(linked.fromLabel || linked.toLabel) : null;
      if (anchor) {
        x = anchor.x + i * 260;
        y = anchor.y + anchor.h + 100;
      } else {
        x = 120 + i * 260;
        y = maxBottomY + 100;
      }
    }

    const color = node.color || (kind === "sticky" ? "#FEF08A" : "#EEF2FF");
    const { data: insertedItem, error: itemErr } = await ctx.supabase
      .from("whiteboard_items")
      .insert({
        whiteboard_id: boardId,
        kind,
        x,
        y,
        width,
        height,
        z_index: kind === "frame" ? 1 : 20 + i,
        text_content: String(node.label ?? "Node").slice(0, 240),
        color,
        meta: {
          style: {
            fontSize: kind === "frame" ? 15 : 14,
            bold: kind === "frame",
            alignH: "center",
            alignV: "middle",
            borderColor: kind === "frame" ? "#94A3B8" : "#6366F1",
            strokeWidth: 2,
          },
        },
      })
      .select("id")
      .single();

    if (!itemErr && insertedItem) {
      const id = String(insertedItem.id);
      keyToItemId.set(node.key, id);
      const bounds = { x, y, w: width, h: height };
      keyToBounds.set(node.key, bounds);
      existingNodesByLabel.set(String(node.label ?? "").trim().toLowerCase(), { id, ...bounds });
    }
  }

  let connectorCount = 0;
  for (let j = 0; j < input.edges.slice(0, 40).length; j += 1) {
    const edge = input.edges[j];
    const fromExisting = edge.fromLabel ? findExisting(edge.fromLabel) : null;
    const toExisting = edge.toLabel ? findExisting(edge.toLabel) : null;
    const fromId = (edge.fromKey ? keyToItemId.get(edge.fromKey) : undefined) ?? fromExisting?.id;
    const toId = (edge.toKey ? keyToItemId.get(edge.toKey) : undefined) ?? toExisting?.id;
    if (!fromId || !toId || fromId === toId) continue;

    const fromBox = (edge.fromKey ? keyToBounds.get(edge.fromKey) : undefined) ?? fromExisting ?? undefined;
    const toBox = (edge.toKey ? keyToBounds.get(edge.toKey) : undefined) ?? toExisting ?? undefined;
    const isVert = fromBox && toBox && Math.abs(toBox.y - fromBox.y) > Math.abs(toBox.x - fromBox.x);
    const isDashed = Boolean(edge.dashed);

    const { error: connErr } = await ctx.supabase.from("whiteboard_items").insert({
      whiteboard_id: boardId,
      kind: "connector",
      x: fromBox ? fromBox.x + fromBox.w : 0,
      y: fromBox ? fromBox.y + Math.round(fromBox.h / 2) : 0,
      width: toBox && fromBox ? Math.max(40, Math.abs(toBox.x - fromBox.x)) : 120,
      height: 40,
      z_index: 60 + j,
      text_content: String(edge.label ?? "").slice(0, 120),
      color: edge.color || "#6366F1",
      from_item_id: fromId,
      to_item_id: toId,
      meta: {
        style: {
          connectorStyle: edge.style || "elbow",
          fromPort: edge.fromPort || (isVert ? "bottom" : "right"),
          toPort: edge.toPort || (isVert ? "top" : "left"),
          arrowStart: false,
          arrowEnd: true,
          startMarker: "none",
          endMarker: "arrow",
          strokeWidth: 2,
          strokeStyle: isDashed ? "dashed" : "solid",
          dashed: isDashed,
          borderColor: edge.color || "#6366F1",
          connectorLabel: String(edge.label ?? "").slice(0, 80),
        },
      },
    });
    if (!connErr) connectorCount += 1;
  }

  return {
    ok: true,
    whiteboard: {
      id: boardId,
      title: boardTitle,
      nodeCount: keyToItemId.size,
      connectorCount,
      href: `/${ctx.workspaceId}/whiteboards/${boardId}`,
    },
  };
}

export async function updateWhiteboardMetaTool(
  ctx: BrainExecutionContext,
  input: {
    action: "rename_board" | "delete_node" | "delete_board";
    whiteboardId?: string | null;
    title?: string | null;
    newTitle?: string | null;
    nodeLabel?: string | null;
  }
): Promise<WhiteboardToolResult> {
  if (!ctx.supabase) return { ok: false, error: "Supabase client unavailable." };
  const existing = await resolveBoard(ctx, {
    whiteboardId: input.whiteboardId,
    title: input.title,
    ignoreTitle: input.action === "rename_board",
  });
  if (!existing) return { ok: false, status: 404, error: "Whiteboard not found." };

  if (input.action === "rename_board") {
    const nextTitle = String(input.newTitle || "").trim().slice(0, 180);
    if (!nextTitle) return { ok: false, error: "New whiteboard title is required." };
    const { data, error } = await ctx.supabase
      .from("whiteboards")
      .update({ title: nextTitle })
      .eq("id", existing.id)
      .select("id, title")
      .single();
    if (error || !data) return { ok: false, error: error?.message || "Could not rename whiteboard." };
    return {
      ok: true,
      whiteboard: { id: String(data.id), title: String(data.title), href: `/${ctx.workspaceId}/whiteboards/${data.id}` },
    };
  }

  if (input.action === "delete_node") {
    const needle = String(input.nodeLabel ?? "").trim().toLowerCase();
    const { data: items } = await ctx.supabase
      .from("whiteboard_items")
      .select("id, text_content, kind")
      .eq("whiteboard_id", existing.id);
    const hit = (items ?? []).find(
      (it) => it.kind !== "connector" && String(it.text_content ?? "").toLowerCase().includes(needle)
    );
    if (!hit) return { ok: false, status: 404, error: `Could not find shape "${input.nodeLabel}".` };
    await ctx.supabase
      .from("whiteboard_items")
      .delete()
      .eq("whiteboard_id", existing.id)
      .or(`id.eq.${hit.id},from_item_id.eq.${hit.id},to_item_id.eq.${hit.id}`);
    return {
      ok: true,
      removedNode: String(hit.text_content ?? ""),
      whiteboard: { id: String(existing.id), title: String(existing.title), href: `/${ctx.workspaceId}/whiteboards/${existing.id}` },
    };
  }

  // delete_board (RBAC: Owner/Admin or creator)
  const canDelete = hasWorkspacePermission(ctx.role, "workspace_assets.delete_shared") || existing.created_by === ctx.userId;
  if (!canDelete) {
    return {
      ok: false,
      code: "FORBIDDEN_RBAC",
      status: 403,
      error: "Deleting whiteboards created by other teammates requires Workspace Owner or Admin permissions.",
    };
  }
  const { error } = await ctx.supabase.from("whiteboards").delete().eq("id", existing.id);
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    deleted: true,
    whiteboard: { id: String(existing.id), title: String(existing.title), href: `/${ctx.workspaceId}/whiteboards` },
  };
}
