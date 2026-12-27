import type { Settings } from "./types";

/**
 * Single canonical list of account-level preferences kept continuous when
 * switching workspaces inside the same account.
 */
export const ACCOUNT_LEVEL_SETTING_KEYS: ReadonlyArray<keyof Settings> = [
  "language",
  "savedTaskFilters",
  "theme",
  "baseMode",
  "displayName",
  "avatarDataUrl",
  "typographyStyle",
  "accentColor",
  "executeAccentColor",
  "planningAccentColor",
  "surfaceStyle",
  "workspaceCornerRadius",
  "themeCornerRadii",
  "taskPaneSide",
  "toolbarLayout",
  "taskPaneLayout",
  "timelineLayout",
  "showIntentFilterBar",
  "weekStartsOn",
];

export function pickAccountLevelSettings(
  settings: Settings | null | undefined,
  options: { includeExtensions?: boolean } = {},
): Partial<Settings> {
  if (!settings) return {};
  const picked: Partial<Settings> = {};
  for (const key of ACCOUNT_LEVEL_SETTING_KEYS) {
    if (settings[key] !== undefined) {
      (picked as unknown as Record<string, unknown>)[key] = settings[key];
    }
  }
  if (options.includeExtensions && settings.extensions !== undefined) {
    picked.extensions = settings.extensions;
  }
  return picked;
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableSerialize(v)}`).join(",")}}`;
}

/** Deep equality check so unchanged object preferences (e.g. themeCornerRadii) never trigger redundant writes. */
export function settingsValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  return stableSerialize(a) === stableSerialize(b);
}
