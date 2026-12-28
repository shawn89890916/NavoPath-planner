export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

function formatSinglePart(part: string, apple: boolean): string {
  const trimmed = part.trim();
  if (/^shift$/i.test(trimmed)) return apple ? "⇧" : "Shift";
  if (/^alt$/i.test(trimmed)) return apple ? "⌥" : "Alt";
  if (/^(cmd|meta)$/i.test(trimmed)) return apple ? "⌘" : "Ctrl";
  if (/^space$/i.test(trimmed)) return "Space";
  return trimmed;
}

export function formatShortcutSteps(combo: string, apple = isApplePlatform()): string[][] {
  if (!combo) return [];
  return combo
    .split(/\s+then\s+/i)
    .map((step) => {
      const normalized = step.trim().replace(/^Ctrl\/Cmd\+/i, apple ? "⌘+" : "Ctrl+");
      return normalized.split("+").map((part) => formatSinglePart(part, apple)).filter(Boolean);
    })
    .filter((parts) => parts.length > 0);
}

export function formatShortcutKeys(combo: string, apple = isApplePlatform()): string[] {
  return formatShortcutSteps(combo, apple).flat();
}
