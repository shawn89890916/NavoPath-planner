export type AiModelOption = {
  id: string;
  label: string;
  family: string;
  tier: "economy" | "standard" | "pro";
  pro: boolean;
};

export type AiModelGroup = {
  family: string;
  models: AiModelOption[];
};

export type AiReasoningMode = "instant" | "low" | "medium" | "high" | "xhigh";

export function modelDisplayName(id: string, supplied?: string): string {
  const base = id.split("/").pop() || id;
  if (supplied?.trim() && supplied.trim().toLowerCase() !== id.toLowerCase() && !/^gpt[-_]\d+.*[-_][a-z]/i.test(supplied)) return supplied.trim();
  const words: Record<string, string> = { gpt: "GPT", deepseek: "DeepSeek", glm: "GLM", ai: "AI", oss: "OSS" };
  return base.replace(/^(claude-[a-z]+)-(\d+)-(\d+)(?=-|$)/i, "$1-$2.$3")
    .split(/[-_]+/).map(w => words[w.toLowerCase()] || w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
    .replace(/^GPT (\d)/, "GPT-$1").replace(/^GLM (\d)/, "GLM-$1").replace(/^O([134])\b/, "o$1");
}

export function effortLabel(mode: AiReasoningMode, lang: "zh" | "en") {
  return (lang === "zh"
    ? { instant: "默认", low: "轻度", medium: "中等", high: "高", xhigh: "极高" }
    : { instant: "Default", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high" })[mode];
}

export function reasoningModesForModel(id: string): AiReasoningMode[] {
  const label = id.replace(/^Pro\//i, "").split("/").pop() || id;
  if (/^gpt-(?:[6-9]|[1-9]\d+|5\.(?:[2-9]|\d{2,}))(?:[.-]|$)/i.test(label)) return ["instant", "low", "medium", "high", "xhigh"];
  if (/^gpt-5\b/i.test(label)) return ["instant", "low", "medium", "high"];
  if (/deepseek-v4(?:\.\d+)?-(?:flash|pro)|gpt-5(?:\.\d+)?|claude-(?:opus|sonnet|haiku)|glm-|qwen3\./i.test(label)) {
    return ["instant", "high", "xhigh"];
  }
  return ["instant"];
}

const MODEL_FAMILIES: Array<{ family: string; pattern: RegExp }> = [{ family: "DeepSeek", pattern: /deepseek/i }];

const PRO_MODEL = /deepseek-v4(?:\.\d+)?-pro/i;
const ECONOMY_MODEL = /deepseek-v4(?:\.\d+)?-flash/i;
const NON_ASSISTANT_MODEL = /(?:ocr|vision|[-_.]vl(?:[-_.]|$)|omni|caption|audio|image|embedding|rerank|translate|mt[-_.])/i;
const ASSISTANT_MODEL_ALLOWLIST = [
  /deepseek-v4(?:\.\d+)?-(?:flash|pro)$/i,
];

export function filterAiModels(ids: string[]): string[] {
  const byLabel = new Map<string, string>();
  ids.forEach((id) => {
    const cleanId = id.replace(/^Pro\//i, "");
    const label = cleanId.split("/").pop() || cleanId;
    if (NON_ASSISTANT_MODEL.test(label) || !ASSISTANT_MODEL_ALLOWLIST.some((pattern) => pattern.test(label))) return;
    const key = label.toLowerCase();
    const existing = byLabel.get(key);
    if (!existing || (/^Pro\//i.test(existing) && !/^Pro\//i.test(id))) byLabel.set(key, id);
  });
  return Array.from(byLabel.values()).sort((a, b) => {
    const modelA = describeAiModel(a);
    const modelB = describeAiModel(b);
    const familyA = MODEL_FAMILIES.findIndex((entry) => entry.family === modelA.family);
    const familyB = MODEL_FAMILIES.findIndex((entry) => entry.family === modelB.family);
    return familyA - familyB || modelB.label.localeCompare(modelA.label);
  });
}

export function describeAiModel(id: string): AiModelOption {
  const cleanId = id.replace(/^Pro\//i, "");
  const family = MODEL_FAMILIES.find((entry) => entry.pattern.test(cleanId))?.family || "Other";
  const tier = PRO_MODEL.test(cleanId) ? "pro" : ECONOMY_MODEL.test(cleanId) ? "economy" : "standard";
  return {
    id,
    label: cleanId === "deepseek-v4.1-flash" ? "DeepSeek V4.1 Flash" : cleanId.split("/").pop() || cleanId,
    family,
    tier,
    pro: tier === "pro",
  };
}

export function groupAiModels(ids: string[]): AiModelGroup[] {
  const familyOrder = [...MODEL_FAMILIES.map((entry) => entry.family), "Other"];
  const groups = new Map<string, AiModelOption[]>();
  const uniqueLabels = new Map<string, string>();
  Array.from(new Set(ids.filter(Boolean))).forEach((id) => {
    const model = describeAiModel(id);
    const key = model.label.toLowerCase();
    const existing = uniqueLabels.get(key);
    const isCanonical = id.includes("/");
    if (!existing || (!existing.includes("/") && isCanonical)) uniqueLabels.set(key, id);
  });
  uniqueLabels.forEach((id) => {
    const model = describeAiModel(id);
    groups.set(model.family, [...(groups.get(model.family) || []), model]);
  });
  return familyOrder
    .filter((family) => groups.has(family))
    .map((family) => ({
      family,
      models: (groups.get(family) || []).sort((a, b) => Number(b.pro) - Number(a.pro) || a.label.localeCompare(b.label)),
    }));
}
