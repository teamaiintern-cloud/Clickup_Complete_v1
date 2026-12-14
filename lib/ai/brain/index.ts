/**
 * ClickUp Brain — Public TypeScript Entry Point (`lib/ai/brain/index.ts`)
 * =======================================================================
 */

export {
  DEFAULT_BRAIN_MODEL,
  SUPPORTED_BRAIN_MODELS,
  resolveConfiguredBrainModel,
  resolveModels,
  getModelFallbackChain,
  getGeminiApiKey,
} from "./config";

export { compiledBrainGraph, runBrainSync, runBrainStream, sanitizeBrainReply } from "./graph";
export { classifyIntent, supervisorRouterNode } from "./agents/supervisor";
export { parseTaskRequest, TaskActionPlanSchema, taskAgentNode } from "./agents/taskAgent";
export {
  buildConversationMessages,
  buildOfflineConversationReply,
  sanitizeHallucinatedWriteClaim,
} from "./agents/conversationAgent";
export {
  parseDateObject,
  parseNaturalDateIso,
  parseDateRangeIso,
  parseDurationMinutes,
  toLocalDateString,
  validateIsoDateString,
} from "./dateParser";
export { evaluateScope, buildOfflineScopeRedirect, extractTopicHint } from "./scope";
export {
  extractLongTermFacts,
  extractRecentEntities,
  getLatestEntity,
  findMatchingMemoryOrHistory,
  loadMemoryContext,
  saveTurnAndMemories,
} from "./memory";
export { retrieveKnowledgeChunks, embedText, shouldQueryKnowledgeBase } from "./rag";

export type {
  ActiveEntity,
  BrainActionCard,
  BrainChatTurn,
  BrainCitation,
  BrainExecutionContext,
  BrainMode,
  BrainRunInput,
  BrainRunResult,
  BrainStreamEvent,
  BrainWorkspaceMetadata,
  LongTermMemoryItem,
  RagChunk,
  RecentWorkspaceTask,
} from "./types";
