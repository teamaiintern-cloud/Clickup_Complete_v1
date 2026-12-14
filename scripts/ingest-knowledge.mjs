#!/usr/bin/env node
/**
 * ClickUp Brain Vector Database Ingestion Script (`scripts/ingest-knowledge.mjs`)
 * ===============================================================================
 *
 * Pure Node.js replacement for `ai/ingest_knowledge.py` — ZERO Python required!
 * Populates Supabase `pgvector` (`public.ai_knowledge_vectors`, migration 0051)
 * with clean, searchable knowledge chunks from THREE authoritative sources:
 *
 *   1. Live App Feature Catalog (`app_feature`)
 *   2. Repository Documentation (`README.md`, `docs/*.md`)
 *   3. Pre-Gzipped Marketing Site Pages (`marketing-pages/*.html.gz`)
 *
 * Generates 768-dim embeddings via Google's lightweight `gemini-embedding-001`
 * REST endpoint (zero local ML models!) and upserts via existing `scripts/db.js`.
 *
 * Usage:
 *   npm run ai:ingest
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { loadEnvironment, connectFromEnvironment } = require("./db.js");

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const EMBEDDING_MODEL = "gemini-embedding-001";
const EMBEDDING_DIM = 768;

const MARKETING_FILES = [
  ["index.html.gz", "ClickUp Overview — One App to Replace Them All"],
  ["pricing.html.gz", "ClickUp Pricing & Plans"],
  ["features.html.gz", "ClickUp Features Overview"],
  ["features/tasks.html.gz", "ClickUp Tasks & Subtasks"],
  ["features/docs.html.gz", "ClickUp Collaborative Docs & Wikis"],
  ["features/whiteboards.html.gz", "ClickUp Whiteboards & Visual Collaboration"],
  ["features/dashboards.html.gz", "ClickUp Dashboards & Analytics"],
  ["features/automations.html.gz", "ClickUp Automations & Workflows"],
  ["features/gantt-chart-view.html.gz", "ClickUp Gantt Chart View"],
  ["features/kanban-board-view.html.gz", "ClickUp Kanban Board View"],
  ["features/calendar-view.html.gz", "ClickUp Calendar View"],
  ["features/views.html.gz", "ClickUp Task Views"],
  ["features/goals.html.gz", "ClickUp Goals & OKRs"],
  ["features/chat.html.gz", "ClickUp Chat & Messaging"],
  ["features/forms.html.gz", "ClickUp Forms & Intake"],
  ["features/templates.html.gz", "ClickUp Templates Center"],
  ["features/time-tracking.html.gz", "ClickUp Time Tracking & Estimates"],
  ["features/sprints.html.gz", "ClickUp Agile Sprints"],
  ["features/mind-maps.html.gz", "ClickUp Mind Maps"],
  ["features/clips.html.gz", "ClickUp Clips Screen Recording"],
  ["ai.html.gz", "ClickUp Brain AI Assistant"],
];

const DOC_FILES = [
  ["README.md", "ClickUp Complete v2 — Platform Overview"],
  ["docs/ARCHITECTURE.md", "System Architecture & Routing Guide"],
  ["docs/AI_AGENT_ARCHITECTURE.md", "ClickUp Brain TypeScript LangGraph Multi-Agent Architecture"],
  ["docs/FEATURE_MATRIX.md", "ClickUp Workspace Feature Matrix"],
];

const APP_FEATURE_CHUNKS = [
  {
    path: "app/workspace-overview",
    title: "ClickUp Workspace Hierarchy & Navigation",
    content:
      "ClickUp organizes work in a clean hierarchy: Workspaces -> Spaces -> Folders (including nested subfolders) -> Lists -> Tasks -> Nested Subtasks and Checklists. Every user who signs up owns their own default Workspace with the Owner role and can switch seamlessly between multiple workspaces using the Topbar Workspace Switcher. Press Ctrl+K anywhere to open the Global Command Center to search tasks, docs, spaces, lists, and people or trigger quick commands.",
  },
  {
    path: "app/task-views",
    title: "All 8 ClickUp Task Views & Protected Views",
    content:
      "Every List supports 8+ interactive views: List View (grouped rows with inline status, priority, Start/Due Dates, and Time Estimate rollups), Board View (drag-and-drop Kanban columns with WIP limits), Calendar View (month/week/day/agenda drag-and-drop), Gantt View (dependencies, baselines, critical path, slack days, and ?view=gantt deep-linking), Table View (spreadsheet grid with custom fields & estimate rollups), Timeline View, Workload View (team capacity & hours), and Team View. Views support AND/OR filters, Me Mode, CSV export, and Owner/Admin Protected View locks.",
  },
  {
    path: "app/rbac-and-invitations",
    title: "3-Tier RBAC Permissions (Owner, Admin, Employee) & Scoped Invitations",
    content:
      "Workspaces enforce a strict 3-tier role hierarchy across UI, Server Actions, and Supabase PostgreSQL Row-Level Security: Owner (full control over workspace, billing/plan, members, Admins, Employees, automations, and deletion), Admin (invite/manage Employees, manage Teams, manage Automations and Settings, cannot demote or remove Owners), and Employee (collaborate on Tasks, Docs, Whiteboards, Dashboards, Chat, Meetings, and Brain AI, cannot manage workspace members or create workspace automations). Invitations can be scoped to the Entire Workspace or a specific Space/Folder/List and deliver live Realtime in-app Notification Bell alerts with Accept/Decline buttons.",
  },
  {
    path: "app/task-templates",
    title: "ClickUp Task Templates Center",
    content:
      "Visit /[id]/templates (or click Use Template in any List toolbar, or Save as Template inside any Task Detail modal) to launch pre-structured tasks with one click. Includes 8 starter templates (Bug Report & Triage, Feature Specification PRD, Sprint Task Standard, QA Release Checklist, Client Onboarding Workflow, Content & Campaign Launch, Incident Postmortem, and Meeting Follow-Up) plus a full Custom Template Builder that pre-configures priority, time estimate, tags, subtasks, and checklists.",
  },
  {
    path: "app/whiteboards-dashboards-automations",
    title: "Enterprise Whiteboards, 12-Column Dashboards & Visual Automations",
    content:
      "Whiteboards (/[id]/whiteboards) provide an infinite canvas with 11 shapes (including Hexagon & Callout), sticky notes, frames, live ClickUp Task Cards, magnetic 4-side ports with 60fps dynamically re-routing Straight/Curved/Elbow connectors, alignment guides, undo/redo, and SVG/PNG/PDF export. Dashboards (/[id]/dashboards) feature drag-and-resize 12-column React Grid Layout cards (KPI counters, Status/Priority pie & bar charts, Sprint Velocity, Workload, and Task Lists). Automations (/[id]/automations) let Owners & Admins build Scope -> When Trigger -> AND/OR Conditions -> Multi-Action workflows with Dry-Run previews and Before/After Activity Logs.",
  },
  {
    path: "app/brain-ai-and-skills",
    title: "ClickUp Brain Multi-Agent AI, Memory & Skills Studio",
    content:
      "ClickUp Brain (/[id]/ai) runs a 100% TypeScript @langchain/langgraph + @langchain/google-genai multi-agent architecture directly inside Next.js API routes with token-by-token SSE streaming, Supabase pgvector RAG over website and app docs, persisted Short-Term conversation threads, and a cross-session Long-Term Brain Memory drawer. Brain's specialist agents directly create and update prioritized Tasks (with Start/Due dates, Gantt timelines, estimates & assignees), draw connected Whiteboard diagrams, build 12-column Dashboards, draft Docs, schedule Meetings, create Goals, and (for Owners/Admins) create Automations. Skills Studio (/[id]/skills) offers 8 one-click agent-aligned skills plus a Custom Skill Builder.",
  },
  {
    path: "app/free-forever-plan",
    title: "Free Forever Plan & Included Services",
    content:
      "This ClickUp workspace operates on the Free Forever plan ($0 forever) with all core capabilities unlocked: unlimited tasks and hierarchy, all 8 views, ClickUp Brain AI & Skills, real-time Chat & Meetings/SyncUp, TipTap + Yjs Docs, Whiteboards, Dashboards, Automations, Task Templates, and 3-tier RBAC security.",
  },
];

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)));
}

function stripHtmlToText(rawHtml) {
  let cleaned = rawHtml.replace(/<(script|style|svg|noscript|template)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  cleaned = cleaned.replace(/<\/?(h1|h2|h3|h4|p|li|div|section|article|br|tr)[^>]*>/gi, "\n");
  cleaned = cleaned.replace(/<[^>]+>/g, " ");
  cleaned = decodeHtmlEntities(cleaned);

  const lines = [];
  const seen = new Set();
  for (const line of cleaned.split(/\r?\n/)) {
    const s = line.replace(/\s+/g, " ").trim();
    if (s.length < 25) continue;
    const lower = s.toLowerCase();
    if (["cookie", "window.", "function(", "gtm-", "rgba(", "@media"].some((n) => lower.includes(n))) {
      continue;
    }
    if (!seen.has(lower)) {
      seen.add(lower);
      lines.push(s);
    }
  }
  return lines.join("\n");
}

function chunkText(text, maxChars = 1100, overlap = 120) {
  const clean = (text || "").trim().replace(/\n{3,}/g, "\n\n");
  if (clean.length < 40) return [];
  if (clean.length <= maxChars) return [clean];

  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + maxChars);
    if (end < clean.length) {
      const nl = clean.lastIndexOf("\n", end);
      const dot = clean.lastIndexOf(". ", end);
      const minPos = start + Math.floor(maxChars / 2);
      const splitAt = Math.max(nl >= minPos ? nl : -1, dot >= minPos ? dot + 1 : -1);
      if (splitAt > start) end = splitAt;
    }
    const piece = clean.slice(start, end).trim();
    if (piece.length >= 40) chunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

async function embedText(text) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:embedContent?key=${encodeURIComponent(apiKey)}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: { parts: [{ text: text.slice(0, 6000) }] },
        taskType: "RETRIEVAL_DOCUMENT",
        outputDimensionality: EMBEDDING_DIM,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const values = data?.embedding?.values;
    if (Array.isArray(values) && values.length === EMBEDDING_DIM) {
      return values.map((v) => Number(v));
    }
  } catch {
    return null;
  }
  return null;
}

function collectAllChunks() {
  const records = [];

  for (const item of APP_FEATURE_CHUNKS) {
    records.push({
      source_type: "app_feature",
      source_path: item.path,
      chunk_index: 0,
      title: item.title,
      content: item.content,
      metadata: { category: "app_catalog" },
    });
  }

  for (const [relPath, title] of DOC_FILES) {
    const full = path.join(REPO_ROOT, relPath);
    if (!fs.existsSync(full)) continue;
    const raw = fs.readFileSync(full, "utf8");
    const chunks = chunkText(raw, 1200).slice(0, 8);
    chunks.forEach((chunk, idx) => {
      records.push({
        source_type: "app_docs",
        source_path: relPath,
        chunk_index: idx,
        title: idx > 0 ? `${title} (Part ${idx + 1})` : title,
        content: chunk,
        metadata: { file: relPath },
      });
    });
  }

  const marketingDir = path.join(REPO_ROOT, "marketing-pages");
  for (const [relPath, title] of MARKETING_FILES) {
    const gzPath = path.join(marketingDir, relPath);
    if (!fs.existsSync(gzPath)) continue;
    try {
      const html = zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8");
      const text = stripHtmlToText(html);
      const chunks = chunkText(text, 1100).slice(0, 3);
      chunks.forEach((chunk, idx) => {
        records.push({
          source_type: "marketing_site",
          source_path: `/${relPath.replace(".html.gz", "").replace("index", "")}`,
          chunk_index: idx,
          title: idx > 0 ? `${title} (${idx + 1})` : title,
          content: chunk,
          metadata: { page: relPath },
        });
      });
    } catch (err) {
      console.warn(`  [skip] ${relPath}: ${err.message}`);
    }
  }

  return records;
}

async function main() {
  loadEnvironment();
  console.log("[ai:ingest] Collecting ClickUp marketing, docs & app feature chunks (pure Node.js)...");
  const records = collectAllChunks();
  console.log(`[ai:ingest] Extracted ${records.length} clean chunks. Generating 768-dim Gemini embeddings...`);

  let embeddedCount = 0;
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    const vec = await embedText(`${rec.title}\n\n${rec.content}`);
    rec.embedding = vec;
    if (vec) embeddedCount += 1;
    if ((i + 1) % 15 === 0 || i + 1 === records.length) {
      console.log(`  Embedded ${i + 1}/${records.length} chunks (${embeddedCount} vectors ready)`);
    }
    if (vec && (i + 1) % 10 === 0) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  const db = await connectFromEnvironment();
  let upserted = 0;
  try {
    for (const r of records) {
      const vecLit =
        Array.isArray(r.embedding) && r.embedding.length === EMBEDDING_DIM
          ? `[${r.embedding.map((v) => Number(v).toFixed(6)).join(",")}]`
          : null;
      await db.query(
        `insert into public.ai_knowledge_vectors
           (source_type, source_path, chunk_index, title, content, metadata, embedding, updated_at)
         values ($1, $2, $3, $4, $5, $6::jsonb, $7::extensions.vector, now())
         on conflict (source_type, source_path, chunk_index) do update set
           title = excluded.title,
           content = excluded.content,
           metadata = excluded.metadata,
           embedding = coalesce(excluded.embedding, public.ai_knowledge_vectors.embedding),
           updated_at = now()`,
        [r.source_type, r.source_path, r.chunk_index, r.title, r.content, JSON.stringify(r.metadata || {}), vecLit]
      );
      upserted += 1;
    }
  } finally {
    await db.end();
  }

  console.log(
    `[ai:ingest] DONE — Upserted ${upserted} chunks (${embeddedCount} with 768-dim pgvector embeddings) into public.ai_knowledge_vectors.`
  );
}

main().catch((err) => {
  console.error("[ai:ingest] FAILED:", err);
  process.exit(1);
});
