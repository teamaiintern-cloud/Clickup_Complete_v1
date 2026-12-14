/**
 * Pure Brain Model Constants & Resolution (`lib/ai/brain/models.ts`)
 * ==================================================================
 *
 * Zero-dependency module safe for both Node.js server code and jsdom/browser
 * imports without pulling `@langchain/*` runtime streams.
 */

export const DEFAULT_BRAIN_MODEL = "gemini-3.5-flash-lite";
export const SUPPORTED_BRAIN_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash-lite",
] as const;

const UI_TO_API_MODEL_MAP: Record<string, string> = {
  "gemini-3.5-flash-lite": "gemini-3.5-flash-lite",
  "gemini-2.5-flash-lite": "gemini-2.5-flash-lite",
  "gemini-flash-3.5": "gemini-3.5-flash-lite",
  "gemini-flash-3.5-lite": "gemini-3.5-flash-lite",
  "gemini-3.5-flash": "gemini-3.5-flash-lite",
};

export function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
}

export function resolveConfiguredBrainModel(): string {
  const raw = (process.env.GEMINI_MODEL || "").trim().toLowerCase();
  if (raw === "gemini-3.5-flash-lite" || raw === "gemini-2.5-flash-lite") {
    return raw;
  }
  return DEFAULT_BRAIN_MODEL;
}

export function resolveModels(requestedUiModel?: string | null): {
  uiModel: string;
  apiModel: string;
} {
  const req = (requestedUiModel || "").trim().toLowerCase();
  const envOverride = (process.env.GEMINI_MODEL || "").trim().toLowerCase();

  let resolved = DEFAULT_BRAIN_MODEL;
  if (req === "gemini-3.5-flash-lite" || req === "gemini-2.5-flash-lite") {
    resolved = req;
  } else if (envOverride === "gemini-3.5-flash-lite" || envOverride === "gemini-2.5-flash-lite") {
    resolved = envOverride;
  } else if (req && UI_TO_API_MODEL_MAP[req]) {
    resolved = UI_TO_API_MODEL_MAP[req];
  }
  return { uiModel: resolved, apiModel: resolved };
}

export function getModelFallbackChain(primaryModel?: string | null): string[] {
  const primary = (primaryModel || resolveModels().apiModel).trim();
  const chain: string[] = [];
  for (const candidate of [primary, ...SUPPORTED_BRAIN_MODELS]) {
    if (candidate && !chain.includes(candidate)) chain.push(candidate);
  }
  return chain;
}
