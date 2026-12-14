# ClickUp Brain — TypeScript LangGraph Multi-Agent Architecture

ClickUp Brain is implemented natively in **100% TypeScript** using official **`@langchain/langgraph`**, **`@langchain/core`**, **`@langchain/google-genai`**, and **`zod`** under `lib/ai/brain/`, running directly in-process inside Next.js 15 Node.js API routes for zero-friction single-shot Netlify deployment.

---

## 1. Graph Topology (`lib/ai/brain/graph.ts`)

```text
Client (/[id]/ai, /[id]/skills, or SyncUp)
  │
  ▼ POST /api/ai/chat/stream (true SSE)  or  POST /api/ai/chat
  │
  ▼ Next.js Route Handler authenticates caller via @supabase/ssr & resolves WorkspaceRole
  │
  ▼ Compiled @langchain/langgraph StateGraph(BrainStateAnnotation) + MemorySaver:
      START
        │
        ▼
      [loadMemory]
        ├─ Loads Short-Term thread messages (public.ai_chat_messages)
        ├─ Builds strictly newest-first recentEntities (Index 0 = immediately preceding turn)
        ├─ Ranks Long-Term memories (public.ai_long_term_memories)
        └─ Queries Supabase pgvector RAG via match_ai_knowledge RPC (768-dim gemini-embedding-001)
        │
        ▼
      [supervisor] (lib/ai/brain/agents/supervisor.ts)
        ├─ Context-aware multi-turn router evaluating recentEntities + shortTermHistory + workspaceContext
        ├─ Whole-word boundary entity matching (prevents short task "AI" hijacking "explain")
        ├─ Routes retries/corrections & Gantt timelines directly to specialist Action Agents
        │
        ├──► [task_agent]         Zod TaskActionPlanSchema primary LLM extraction + hardened fallback
        │                         + direct Supabase CRUD + canonical dateInputToIso() + DB read-back verification
        ├──► [whiteboard_agent]   Non-overlapping shapes + port-linked solid/dashed connectors
        ├──► [dashboard_agent]    12-column React Grid Layout KPI & chart widgets
        ├──► [workspace_agent]    Docs, Meetings (w/ invitee notifications), Goals, Owner/Admin-only Automations, Memory
        └──► [conversation_agent] Smart Context-Aware Scope Guardrail + pgvector RAG + Skills + Anti-Hallucination
        │
        ▼
      [finalizeAndSaveMemory]
        ├─ Strips stray [1] brackets & raw UUIDs; blocks hallucinated write claims if 0 actions ran
        └─ Persists user + assistant turns & newly extracted Long-Term memories directly in Supabase
        │
        ▼
      END
  │
  ▼ Client (app/(workspace)/[id]/ai/page.tsx & features/skills/SkillsHub.tsx)
      Immediately calls invalidateWorkspaceActionCaches(queryClient, workspaceId, cards)
      on BOTH onAction and done events -> SPA navigation to List/Gantt/Task Modal/Whiteboard/Dashboard
      instantly renders fresh DB values with zero stale cache!
```

---

## 2. Module Map (`lib/ai/brain/`)

| File | Responsibility |
|---|---|
| `lib/ai/brain/models.ts` | Zero-dependency model constants (`gemini-3.5-flash-lite` primary, `gemini-2.5-flash-lite` failover) safe for both Node and jsdom/browser imports. |
| `lib/ai/brain/config.ts` | `ChatGoogleGenerativeAI` factory, `invokeChatModel()`, `invokeStructuredModel()` (Zod `withStructuredOutput`), and live `streamChatModel()` (`llm.stream()`). |
| `lib/ai/brain/types.ts` | Shared TypeScript contracts (`BrainActionCard`, `ActiveEntity`, `BrainExecutionContext`, `BrainRunInput`, `BrainRunResult`, `BrainStreamEvent`). |
| `lib/ai/brain/state.ts` | Official `Annotation.Root` (`BrainStateAnnotation`) shared across all `StateGraph` nodes. |
| `lib/ai/brain/dateParser.ts` | Natural-language date, range, typo (`itstart today ... after 3 days`), day-first (`18 december`, `18/12`), month-first, relative offset & estimate parser anchored on canonical `dateInputToIso()` (`YYYY-MM-DDT12:00:00.000Z`). |
| `lib/ai/brain/scope.ts` | Smart Context-Aware Scope Guardrail: redirects unrelated topics (e.g., general SAP essays, physics trivia) in 1–2 natural, varied sentences while keeping ClickUp-contextualized prompts (`"How can I manage an SAP implementation project in ClickUp?"`) 100% in-scope. |
| `lib/ai/brain/memory.ts` | Direct Supabase Short-Term & Long-Term Memory loader/saver + non-mutating newest-first `extractRecentEntities()`. |
| `lib/ai/brain/rag.ts` | Direct Supabase `pgvector` `match_ai_knowledge` hybrid semantic + full-text retriever (`gemini-embedding-001` 768-dim REST embeddings). |
| `lib/ai/brain/tools/*.ts` | Direct in-process Supabase + RBAC tools (`taskTools.ts`, `whiteboardTools.ts`, `dashboardTools.ts`, `workspaceTools.ts`). |
| `lib/ai/brain/agents/*.ts` | LangGraph nodes: `supervisor.ts`, `taskAgent.ts`, `whiteboardAgent.ts`, `dashboardAgent.ts`, `workspaceAgent.ts`, `conversationAgent.ts`. |
| `lib/ai/brain/graph.ts` | Compiled `StateGraph` + `MemorySaver`, exposing `runBrainSync()` and live AsyncGenerator `runBrainStream()`. |
| `lib/ai/cacheInvalidation.ts` | Shared TanStack React Query cache invalidation helper called on `onAction` and `done`. |
| `scripts/ingest-knowledge.mjs` | Pure Node.js knowledge base chunker & `pgvector` embedder (`npm run ai:ingest`). |

---

## 3. Manual Date-Verification Integrity Guarantees

1. **Client Cache Sync:** `invalidateWorkspaceActionCaches()` immediately invalidates `["tasks"]`, `["task"]`, `["workspaceTasks"]`, `["myTasks"]`, `["myWork"]`, `["assignedToMe"]`, `["homeTasks"]`, `["user2task"]`, `["spaceOverview"]`, `["folderOverview"]`, `["folderView"]`, `["allWorkspaceTasksRollup"]`, and `["hierarchy"]` on every `onAction` and `done` event.
2. **Canonical Midday-UTC Format:** All dates written by Brain pass through `dateInputToIso()` (`YYYY-MM-DDT12:00:00.000Z`) and read back through `isoToDateInput()` — identical to `TaskTableRow.tsx` and `MainContentTask.tsx`, preventing ±1 day timezone shifts.
3. **Strict DB Read-Back Verification:** `updateTaskTool` executes `.update(patch).eq("id", target.id).select(...).single()` and verifies that written `start_date` / `due_date` values match the returned row before emitting an Action Card.
4. **Surgical Partial Patching:** Updating `due_date` NEVER touches or wipes an existing `start_date` (and vice-versa).
5. **Strict Target Resolution:** `"my recently made task"` resolves via `created_at DESC`; pronoun follow-ups (`"this"`, `"it"`, `"this due date"`) strictly target `recentEntities[0]` (the exact task acted on in the immediately preceding turn).
