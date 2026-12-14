/**
 * Whiteboard Specialist Agent (`lib/ai/brain/agents/whiteboardAgent.ts`)
 * ======================================================================
 *
 * Designs, upgrades (adding shapes connected to existing nodes with solid or
 * dashed arrows), renames, and deletes real ClickUp Whiteboards directly via
 * Supabase + RBAC.
 */

import { getLatestEntity } from "../memory";
import type { BrainGraphState } from "../state";
import {
  buildDiagramLayout,
  createOrUpgradeWhiteboardTool,
  inferShapeKindAndColor,
  updateWhiteboardMetaTool,
} from "../tools/whiteboardTools";
import type { BrainActionCard } from "../types";

function extractWhiteboardSpec(prompt: string): {
  title: string;
  nodeLabels: string[];
  layout: "horizontal" | "vertical" | "grid";
  connectNodes: boolean;
} {
  const text = prompt.trim();
  const lower = text.toLowerCase();

  let layout: "horizontal" | "vertical" | "grid" = "horizontal";
  if (/(retro|retrospective|brainstorm|sticky|ideas|swot)/.test(lower)) layout = "grid";
  else if (/(flowchart|flow chart|decision|vertical|step-by-step)/.test(lower)) layout = "vertical";

  let title = "Workspace Architecture Diagram";
  const quoted = text.match(/["']([^"']{2,100})["']/);
  if (quoted?.[1]) {
    title = quoted[1].trim();
  } else {
    const beforeWb = text.match(
      /(?:create|build|make|draw|design|generate)\s+(?:a\s+|an\s+|new\s+)?(.+?)\s+(?:whiteboard|diagram|flowchart|board|canvas)\b/i
    );
    if (beforeWb?.[1] && beforeWb[1].trim().length >= 2) {
      title = beforeWb[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
    } else {
      const afterFor = text.match(
        /(?:whiteboard|diagram|flowchart)\s+(?:for|of|called|named|titled)\s+(.+?)(?:\s+with\b|[.,!?]|$)/i
      );
      if (afterFor?.[1]) title = afterFor[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }

  let nodeLabels: string[] = [];
  const withMatch = text.match(
    /\b(?:with|showing|containing|including|connecting|nodes?:?)\s+(.+?)(?:\s+(?:connected\s+by|linked\s+by|using\s+arrows|with\s+arrows|in\s+a\s+)|[.,!?]|$)/i
  );
  if (withMatch?.[1]) {
    const raw = withMatch[1]
      .trim()
      .replace(/\s+connected\s+by.*$/i, "")
      .replace(/\b(?:boxes|nodes|shapes|cards|components)\s+(?:for|of)\s+/i, "");
    nodeLabels = raw
      .split(/\s*(?:,|->|→|;|\band\b)\s*/i)
      .map((p) => p.replace(/^[\s"'.-:]+|[\s"'.-:]+$/g, ""))
      .filter((p) => p.length >= 2);
  }

  if (nodeLabels.length < 2) {
    if (lower.includes("retro")) nodeLabels = ["What Went Well", "What To Improve", "Action Items"];
    else if (lower.includes("onboarding") || lower.includes("user journey")) {
      nodeLabels = ["Sign Up", "Workspace Setup", "Invite Team", "First Task Shipped"];
    } else if (lower.includes("flowchart") || lower.includes("approval")) {
      nodeLabels = ["Submit Request", "Manager Review?", "Approved & Shipped", "Revisions Needed"];
    } else {
      nodeLabels = ["Client App", "API Gateway", "Application Service", "Postgres Database"];
    }
  }

  return {
    title,
    nodeLabels: nodeLabels.slice(0, 12),
    layout,
    connectNodes: layout !== "grid" || lower.includes("arrow") || lower.includes("connect"),
  };
}

function extractUpgradeSpec(prompt: string): {
  addNodeLabels: string[];
  connectToLabel: string | null;
  dashedArrow: boolean;
} {
  const text = prompt.trim();
  const lower = text.toLowerCase();
  const dashedArrow = lower.includes("dashed") || lower.includes("dotted");

  let addNodeLabels: string[] = [];
  const addMatch = text.match(
    /\b(?:add(?:ing)?|append(?:ing)?|insert(?:ing)?)\s+(?:a\s+|an\s+|new\s+)?(.+?)(?:\s+(?:node|shape|box|card|sticky)\b|\s+(?:connected|linked|attached)\s+to\b|\s+to\s+(?:it|the\s+board|that\s+whiteboard)\b|[.,!?]|$)/i
  );
  if (addMatch?.[1]) {
    addNodeLabels = addMatch[1]
      .split(/\s*(?:,|;|\band\b)\s*/i)
      .map((p) =>
        p
          .replace(/\b(?:node|shape|box|card|sticky)\b$/i, "")
          .replace(/^[\s"'.:-]+|[\s"'.:-]+$/g, "")
      )
      .filter((p) => p.length >= 2);
  }
  if (addNodeLabels.length === 0) addNodeLabels = ["New Component"];

  const connMatch = text.match(
    /\b(?:connected|linked|pointing|attached)\s+to\s+(?:the\s+)?([A-Za-z0-9 _-]{2,60}?)(?:\s+(?:with|using|via|node|shape)\b|[.,!?]|$)/i
  );
  const connectToLabel = connMatch?.[1]?.replace(/^[\s"'.:-]+|[\s"'.:-]+$/g, "") ?? null;

  return { addNodeLabels: addNodeLabels.slice(0, 6), connectToLabel, dashedArrow };
}

function resolveActiveBoard(state: BrainGraphState, prompt: string): { boardId: string | null; boardTitle: string | null } {
  const lower = prompt.toLowerCase();
  for (const ent of state.recentEntities) {
    if (ent.entityType === "whiteboard" && ent.status !== "deleted") {
      const t = (ent.title || "").trim();
      if (t && lower.includes(t.toLowerCase())) return { boardId: ent.entityId || null, boardTitle: t };
    }
  }
  const latest = getLatestEntity(state.recentEntities, "whiteboard");
  return { boardId: latest?.entityId || null, boardTitle: latest?.title || null };
}

/** LangGraph Node: `whiteboard_agent` */
export async function whiteboardAgentNode(state: BrainGraphState): Promise<Partial<BrainGraphState>> {
  const prompt = state.userInput.trim();
  const intent = state.intent || "create_whiteboard";
  const ctx = state.execCtx;
  if (!ctx) return { finalResponse: "Workspace session is unavailable right now." };

  const actions: BrainActionCard[] = [...state.executedActions];
  const { boardId, boardTitle } = resolveActiveBoard(state, prompt);

  if (intent === "rename_whiteboard") {
    const m = prompt.match(/\bto\s+["']?([^"'.!?]{2,140})["']?\s*$/i);
    const newTitle = m?.[1]?.trim() || "Updated Whiteboard";
    const res = await updateWhiteboardMetaTool(ctx, {
      action: "rename_board",
      whiteboardId: boardId,
      title: boardTitle,
      newTitle,
    });
    if (!res.ok || !res.whiteboard) {
      return { finalResponse: `I couldn't rename that whiteboard right now: **${res.error || "Unknown error"}**` };
    }
    actions.push({
      entityId: res.whiteboard.id,
      entityType: "whiteboard",
      title: res.whiteboard.title,
      subtitle: "Whiteboard Renamed",
      href: res.whiteboard.href,
      badges: ["Whiteboard Updated", "Renamed"],
      details: { "New Title": res.whiteboard.title },
    });
    return {
      executedActions: actions,
      finalResponse: `Renamed the ClickUp Whiteboard to **${res.whiteboard.title}**.\n\nClick **Open in Workspace** below to continue editing.`,
    };
  }

  if (intent === "upgrade_whiteboard") {
    const up = extractUpgradeSpec(prompt);
    const nodes = up.addNodeLabels.map((label, idx) => {
      const { kind, color } = inferShapeKindAndColor(label);
      return { key: `add_${idx}`, kind, label, width: 210, height: 92, color };
    });
    const edges = up.connectToLabel
      ? nodes.map((n) => ({
          fromLabel: up.connectToLabel!,
          toKey: n.key,
          style: "elbow" as const,
          dashed: up.dashedArrow,
          color: "#6366F1",
        }))
      : [];
    const res = await createOrUpgradeWhiteboardTool(ctx, {
      action: "upgrade_board",
      whiteboardId: boardId,
      title: boardTitle,
      nodes,
      edges,
    });
    if (!res.ok || !res.whiteboard) {
      return { finalResponse: `I couldn't upgrade that whiteboard right now: **${res.error || "Unknown error"}**` };
    }
    const added = up.addNodeLabels.join(", ");
    const arrowStyle = up.dashedArrow ? "dashed arrow" : "smart arrow";
    const badges = ["Whiteboard Upgraded", `+${up.addNodeLabels.length} Shape(s)`];
    if (up.dashedArrow) badges.push("Dashed Arrow");
    actions.push({
      entityId: res.whiteboard.id,
      entityType: "whiteboard",
      title: res.whiteboard.title,
      subtitle: `Added ${added}`,
      href: res.whiteboard.href,
      badges,
      details: {
        "Added Nodes": added,
        Connection: up.connectToLabel ? `${up.connectToLabel} → ${added} (${arrowStyle})` : "Placed on canvas",
      },
    });
    return {
      executedActions: actions,
      finalResponse: `Upgraded the ClickUp Whiteboard **${res.whiteboard.title}** by adding **${added}**${up.connectToLabel ? ` connected to **${up.connectToLabel}** via a ${arrowStyle}` : ""}.\n\nClick **Open in Workspace** below to view the updated diagram.`,
    };
  }

  if (intent === "delete_whiteboard_node") {
    const m = prompt.match(/\b(?:delete|remove)\s+(?:the\s+)?([A-Za-z0-9 _-]{2,60}?)\s+(?:node|shape|box|sticky)\b/i);
    const nodeLabel = m?.[1]?.trim() || "";
    const res = await updateWhiteboardMetaTool(ctx, {
      action: "delete_node",
      whiteboardId: boardId,
      title: boardTitle,
      nodeLabel,
    });
    if (!res.ok || !res.whiteboard) {
      return { finalResponse: `I couldn't remove that shape: **${res.error || "Unknown error"}**` };
    }
    const removed = res.removedNode || nodeLabel;
    actions.push({
      entityId: res.whiteboard.id,
      entityType: "whiteboard",
      title: res.whiteboard.title,
      subtitle: `Removed shape ${removed}`,
      href: res.whiteboard.href,
      badges: ["Whiteboard Updated"],
      details: { Removed: removed },
    });
    return {
      executedActions: actions,
      finalResponse: `Removed **${removed}** (and its attached connectors) from **${res.whiteboard.title}**.`,
    };
  }

  if (intent === "delete_whiteboard") {
    const res = await updateWhiteboardMetaTool(ctx, {
      action: "delete_board",
      whiteboardId: boardId,
      title: boardTitle,
    });
    if (res.code === "FORBIDDEN_RBAC" || res.status === 403) {
      return {
        finalResponse:
          "Deleting whiteboards created by other teammates requires **Workspace Owner** or **Admin** permissions.",
      };
    }
    if (!res.ok || !res.whiteboard) {
      return { finalResponse: `I couldn't delete that whiteboard: **${res.error || "Unknown error"}**` };
    }
    actions.push({
      entityId: res.whiteboard.id,
      entityType: "whiteboard",
      title: res.whiteboard.title,
      subtitle: "Whiteboard Deleted",
      href: res.whiteboard.href,
      badges: ["Whiteboard Deleted"],
      details: { Status: "Deleted" },
      status: "deleted",
    });
    return {
      executedActions: actions,
      finalResponse: `Deleted the ClickUp Whiteboard **${res.whiteboard.title}**.`,
    };
  }

  // Create new Whiteboard diagram
  const spec = extractWhiteboardSpec(prompt);
  const { nodes, edges } = buildDiagramLayout(spec);
  const res = await createOrUpgradeWhiteboardTool(ctx, {
    action: "create_diagram",
    title: spec.title,
    nodes,
    edges,
  });
  if (!res.ok || !res.whiteboard) {
    return { finalResponse: `I couldn't build that whiteboard right now: **${res.error || "Unknown error"}**` };
  }

  const nodeCount = res.whiteboard.nodeCount ?? spec.nodeLabels.length;
  const connCount = res.whiteboard.connectorCount ?? Math.max(0, spec.nodeLabels.length - 1);
  actions.push({
    entityId: res.whiteboard.id,
    entityType: "whiteboard",
    title: res.whiteboard.title,
    subtitle: `${nodeCount} canvas objects · ${connCount} connected arrows`,
    href: res.whiteboard.href,
    badges: ["Whiteboard Created", `${nodeCount} Shapes`, `${connCount} Arrows`],
    details: {
      Components: spec.nodeLabels.join(" → "),
      Layout: `${spec.layout.charAt(0).toUpperCase() + spec.layout.slice(1)} auto-layout with magnetic port arrows`,
    },
  });
  return {
    executedActions: actions,
    finalResponse:
      `Created the ClickUp Whiteboard **${res.whiteboard.title}** with **${nodeCount}** positioned shapes and **${connCount}** dynamic port-linked arrows.\n\n` +
      `- **Flow:** ${spec.nodeLabels.join(" → ")}\n` +
      `- **Interactive:** Drag any shape on the canvas and all connected arrows re-route automatically.\n\n` +
      `Click **Open in Workspace** below to view and edit the live canvas.`,
  };
}
