import { callAiAssistant, type AiSemanticSearchMatch } from "../aiAssistantApi";
import type { Language } from "../types";
import type { CommandSearchResult } from "./commandSearch";

export type SemanticSearchCandidate = {
  id: string;
  kind: string;
  title: string;
  subtitle?: string;
  snippet?: string;
};

export type AnnotatedSearchResult = CommandSearchResult & {
  source: "promoted" | "instant" | "ai";
  aiReason?: string;
  aiScore?: number;
  aiPromoted?: boolean;
};

export type HybridSearchGroups = {
  promoted: AnnotatedSearchResult[];
  instant: AnnotatedSearchResult[];
  aiFuzzy: AnnotatedSearchResult[];
};

const MAX_CANDIDATES = 120;
const MAX_PROMOTED = 2;
const MAX_AI_FUZZY = 6;
const MIN_AI_SCORE = 0.45;
const PROMOTE_SCORE = 0.85;
const CACHE_LIMIT = 32;

const semanticCache = new Map<string, AiSemanticSearchMatch[]>();

function cacheGet(key: string): AiSemanticSearchMatch[] | undefined {
  const value = semanticCache.get(key);
  if (!value) return undefined;
  semanticCache.delete(key);
  semanticCache.set(key, value);
  return value;
}

function cacheSet(key: string, value: AiSemanticSearchMatch[]) {
  if (semanticCache.has(key)) semanticCache.delete(key);
  semanticCache.set(key, value);
  while (semanticCache.size > CACHE_LIMIT) {
    const oldest = semanticCache.keys().next().value;
    if (oldest === undefined) break;
    semanticCache.delete(oldest);
  }
}

export function clearAiSemanticSearchCache() {
  semanticCache.clear();
}

function priorityBucket(item: CommandSearchResult): number {
  if (item.kind === "task") return item.completed ? 5 : 0;
  if (item.kind === "project") return 1;
  if (item.kind === "habit") return 2;
  if (item.kind === "course") return 3;
  if (item.kind === "book") return 4;
  if (item.kind === "action") return 6;
  return 7;
}

export function buildSemanticSearchCandidates(
  index: readonly CommandSearchResult[],
  maxItems = MAX_CANDIDATES,
): SemanticSearchCandidate[] {
  const prioritized = [...index].sort((a, b) => priorityBucket(a) - priorityBucket(b));
  return prioritized.slice(0, maxItems).map((item) => {
    const snippet = item.text && item.text !== item.title.toLowerCase()
      ? item.text.replace(/\s+/g, " ").trim().slice(0, 140)
      : undefined;
    return {
      id: item.id,
      kind: item.kind,
      title: item.title.slice(0, 140),
      ...(item.subtitle ? { subtitle: item.subtitle.slice(0, 140) } : {}),
      ...(snippet ? { snippet } : {}),
    };
  });
}

export function mergeHybridSearchResults(
  instantResults: readonly CommandSearchResult[],
  aiMatches: readonly AiSemanticSearchMatch[],
  indexById: Map<string, CommandSearchResult>,
): HybridSearchGroups {
  const validAi = [...aiMatches]
    .filter((match) => Number.isFinite(match.score) && match.score >= MIN_AI_SCORE && indexById.has(match.id))
    .sort((a, b) => b.score - a.score);

  const aiById = new Map<string, AiSemanticSearchMatch>();
  for (const match of validAi) {
    if (!aiById.has(match.id)) aiById.set(match.id, match);
  }

  const topExactId = instantResults[0]?.matchTier === "exact" ? instantResults[0].id : undefined;
  const promoted: AnnotatedSearchResult[] = [];
  const promotedIds = new Set<string>();

  for (const match of validAi) {
    if (promoted.length >= MAX_PROMOTED) break;
    if (!match.promote || match.score < PROMOTE_SCORE) continue;
    // Keep an already-#1 exact match in place instead of duplicating it into a promoted header.
    if (match.id === topExactId) continue;
    const base = indexById.get(match.id);
    if (!base || promotedIds.has(base.id)) continue;
    promotedIds.add(base.id);
    promoted.push({
      ...base,
      source: "promoted",
      aiPromoted: true,
      aiScore: match.score,
      aiReason: match.reason,
    });
  }

  const instant: AnnotatedSearchResult[] = [];
  const instantIds = new Set<string>();
  for (const item of instantResults) {
    if (promotedIds.has(item.id) || instantIds.has(item.id)) continue;
    instantIds.add(item.id);
    const ai = aiById.get(item.id);
    instant.push({
      ...item,
      source: "instant",
      ...(ai ? { aiReason: ai.reason, aiScore: ai.score } : {}),
    });
  }

  const aiFuzzy: AnnotatedSearchResult[] = [];
  for (const match of validAi) {
    if (aiFuzzy.length >= MAX_AI_FUZZY) break;
    if (promotedIds.has(match.id) || instantIds.has(match.id)) continue;
    const base = indexById.get(match.id);
    if (!base) continue;
    aiFuzzy.push({
      ...base,
      source: "ai",
      aiScore: match.score,
      aiReason: match.reason,
    });
  }

  return { promoted, instant, aiFuzzy };
}

export async function runAiSemanticSearch(params: {
  query: string;
  index: readonly CommandSearchResult[];
  lang: Language;
  signal: AbortSignal;
  fingerprint?: string;
}): Promise<AiSemanticSearchMatch[]> {
  const trimmed = params.query.trim();
  if (trimmed.length < 2 || params.index.length === 0) return [];
  const cacheKey = `${params.fingerprint || ""}::${params.lang}::${trimmed.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  try {
    const candidates = buildSemanticSearchCandidates(params.index);
    const result = await callAiAssistant({
      mode: "semantic_search",
      message: trimmed,
      reasoningMode: "instant",
      lang: params.lang,
      context: { language: params.lang, candidates },
      signal: params.signal,
      timeoutMs: 8_000,
    });
    if (params.signal.aborted || !result.ok || !Array.isArray(result.searchMatches)) {
      return [];
    }
    const sanitized = result.searchMatches.slice(0, 8).flatMap((item) => {
      if (!item || typeof item.id !== "string") return [];
      const score = Number(item.score);
      if (!Number.isFinite(score) || score < MIN_AI_SCORE) return [];
      const clamped = Math.max(0, Math.min(1, score));
      return [{
        id: item.id,
        score: clamped,
        promote: Boolean(item.promote) && clamped >= PROMOTE_SCORE,
        reason: typeof item.reason === "string" ? item.reason.trim().slice(0, 48) : undefined,
      }];
    });
    cacheSet(cacheKey, sanitized);
    return sanitized;
  } catch {
    return [];
  }
}
