export type SemanticSearchCandidate = {
  id: string;
  kind: string;
  title: string;
  subtitle?: string;
  snippet?: string;
};

export type SemanticSearchMatch = {
  id: string;
  score: number;
  promote: boolean;
  reason: string;
};

const MAX_CANDIDATES = 120;
const MAX_MATCHES = 8;
const MIN_SCORE = 0.45;
const PROMOTE_THRESHOLD = 0.85;

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function sanitizeSemanticSearchCandidates(raw: unknown): SemanticSearchCandidate[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SemanticSearchCandidate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = cleanText(record.id, 120);
    const kind = cleanText(record.kind, 24);
    const title = cleanText(record.title, 140);
    if (!id || !kind || !title || seen.has(id)) continue;
    seen.add(id);
    const subtitle = cleanText(record.subtitle, 140);
    const snippet = cleanText(record.snippet, 140);
    out.push({
      id,
      kind,
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(snippet ? { snippet } : {}),
    });
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

export function buildSemanticSearchMessages(
  query: string,
  candidates: readonly SemanticSearchCandidate[],
  language: "zh" | "en",
): Array<{ role: "system" | "user"; content: string }> {
  const isZh = language === "zh";
  const reasonRule = isZh
    ? "reason 为极简中文短语（≤16字），说明为何相关（如“语义相关：物理模考”“近义：复习笔记”）。"
    : "reason must be a concise phrase (<=8 words) explaining why it matches.";
  const system = [
    "You are a fast semantic fuzzy search reranker for NavoPath (a personal planning workspace).",
    "Given a user query and a list of workspace items (tasks, projects, habits, courses, books, actions, settings), find the best semantic matches.",
    "Support cross-language matches (Chinese/English), synonyms, colloquial phrasing, intent matching, and typos/fuzzy spelling.",
    "Return STRICT JSON ONLY with no markdown prose:",
    '{"matches":[{"id":"exact-item-id","score":0.0,"promote":false,"reason":"short reason"}]}',
    "Rules:",
    "1. Only use exact `id` values present in the provided candidates list. Never invent IDs.",
    `2. Include at most ${MAX_MATCHES} items with score >= ${MIN_SCORE}. Return {"matches":[]} if nothing is genuinely relevant.`,
    `3. Set promote=true ONLY when score >= ${PROMOTE_THRESHOLD} AND the item is an unmistakably strong direct answer to the user's intent that deserves to jump to the top.`,
    `4. ${reasonRule}`,
    "5. Sort matches by score descending.",
  ].join("\n");

  const compactList = candidates.map((item) => {
    const extra = [item.subtitle, item.snippet].filter(Boolean).join(" | ");
    return `${item.id} [${item.kind}] ${item.title}${extra ? ` — ${extra}` : ""}`;
  }).join("\n");

  const user = `Query: ${cleanText(query, 200)}\n\nCandidates:\n${compactList}`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

function extractJsonSlice(rawText: string): unknown {
  const stripped = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    // Fall through to balanced-brace extraction.
  }
  const first = stripped.indexOf("{");
  if (first === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = first; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") depth += 1;
    if (ch === "}") depth -= 1;
    if (depth === 0) {
      try {
        return JSON.parse(stripped.slice(first, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function parseSemanticSearchPayload(
  rawText: string,
  validIds: Set<string>,
): SemanticSearchMatch[] {
  const parsed = extractJsonSlice(rawText);
  if (!parsed || typeof parsed !== "object") return [];
  const rawMatches = (parsed as Record<string, unknown>).matches;
  if (!Array.isArray(rawMatches)) return [];
  const bestById = new Map<string, SemanticSearchMatch>();
  for (const item of rawMatches) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!id || !validIds.has(id)) continue;
    const rawScore = Number(record.score);
    if (!Number.isFinite(rawScore)) continue;
    const score = Math.max(0, Math.min(1, Number(rawScore.toFixed(3))));
    if (score < MIN_SCORE) continue;
    const promote = Boolean(record.promote) && score >= PROMOTE_THRESHOLD;
    const reason = cleanText(record.reason, 48);
    const existing = bestById.get(id);
    if (!existing || score > existing.score) {
      bestById.set(id, { id, score, promote, reason });
    }
  }
  return [...bestById.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_MATCHES);
}
