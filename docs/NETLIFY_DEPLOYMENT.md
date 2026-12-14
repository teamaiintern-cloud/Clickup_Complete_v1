# Netlify Single-Shot Deployment Guide (Zero Python Required)

ClickUp Complete v2 deploys as a **single, unified Next.js 15 application on Netlify** via `@netlify/plugin-nextjs` (OpenNext).

Because **ClickUp Brain** runs natively in **100% TypeScript (`@langchain/langgraph` + `@langchain/core` + `@langchain/google-genai` + `zod`)** directly inside the Next.js API routes (`/api/ai/chat`, `/api/ai/chat/stream`, `/api/ai/summarize`), there is:
- **NO** separate Python microservice (`ai/server.py` removed)
- **NO** `PYTHON_BIN`, `AI_PYTHON_SERVICE_URL`, or `AI_PYTHON_SERVICE_SECRET`
- **NO** HTTP loopback calls between agents and Next.js routes — every agent tool queries Supabase directly in-process under the caller's authenticated SSR client & Postgres RLS!

---

## 1. Netlify Build Configuration (`netlify.toml`)

`netlify.toml` is already pre-configured:

```toml
[build]
  command = "npm run build:slim"
  publish = ".next"

[build.environment]
  NODE_VERSION = "20"
  NPM_FLAGS = "--include=dev"
  NEXT_TELEMETRY_DISABLED = "1"
  BUILD_MAX_OLD_SPACE_MB = "3072"

[[plugins]]
  package = "@netlify/plugin-nextjs"
```

### Lambda Bundle-Size Protection (`next.config.mjs`)
- `outputFileTracingExcludes` keeps `public/assets/**/*`, `tests/**/*`, `docs/**/*`, `supabase/**/*`, `scripts/**/*`, and `.git/**/*` out of serverless function bundles.
- `outputFileTracingIncludes` attaches `./marketing-pages/**/*` **only** to `/api/marketing-render/[[...slug]]`, keeping all workspace & AI functions fast and small.

---

## 2. Required Netlify Environment Variables

Set these under **Site Configuration -> Environment variables** in Netlify:

| Variable | Required | Value / Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase anon/publishable key |
| `DATABASE_URL` | Optional (CLI only) | Used for `npm run db:migrate` & `npm run ai:ingest` |
| `NEXT_PUBLIC_SITE_URL` | Yes | `https://<your-site>.netlify.app` |
| `GEMINI_API_KEY` | Recommended | Google AI Studio API key for live ClickUp Brain (`gemini-3.5-flash-lite`) |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.5-flash-lite` (auto-failover to `gemini-2.5-flash-lite`) |
| `SECRETS_SCAN_OMIT_KEYS` | Recommended | `NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,NEXT_PUBLIC_SITE_URL,GEMINI_MODEL` |
| `EMAIL_FROM` / `PASS` | Optional | SMTP sender credentials for `/api/send-email` |

---

## 3. Supabase Auth Redirect URLs

In **Supabase Dashboard -> Authentication -> URL Configuration**, add your production domain:

```text
https://<your-site>.netlify.app/auth/callback
https://<your-site>.netlify.app/auth/confirm
```

---

## 4. Populate `pgvector` Knowledge Base (One-Time Pure Node.js Command)

Run locally (or in CI) whenever docs or marketing pages change — zero Python required:

```bash
npm run db:migrate:check
npm run ai:ingest
```

This executes `scripts/ingest-knowledge.mjs` in pure Node.js, generating 768-dim `gemini-embedding-001` embeddings and upserting all chunks into `public.ai_knowledge_vectors`.

---

## 5. Post-Deploy Smoke Checklist

1. `GET https://<site>/` and `/pricing` -> HTTP 200 UTF-8 HTML (ClickUp marketing site, zero binary garbage).
2. `GET https://<site>/api/ai/chat` -> `{ "ok": true, "provider": "gemini", "engine": "langgraph-ts", "model": "gemini-3.5-flash-lite" }`.
3. Sign in at `/login`, open ClickUp Brain (`/[id]/ai`), run a task date update, click **Open in Workspace**, and verify the List row & Task Detail Modal update immediately without a reload.
