import type { Language } from "../types";

export function exactMinutesTitle(minutes: number, lang: Language): string {
  const rounded = Math.round(minutes);
  return lang === "zh" ? `${rounded} 分钟` : `${rounded} min`;
}

export function formatMetricMinutes(minutes: number, lang: Language): string {
  const rounded = Math.round(minutes);
  if (!Number.isFinite(rounded)) return "—";
  const sign = rounded < 0 ? "−" : "";
  const abs = Math.abs(rounded);
  if (abs < 60) {
    return lang === "zh" ? `${sign}${abs} 分钟` : `${sign}${abs} min`;
  }
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  if (lang === "zh") {
    return rest > 0 ? `${sign}${hours} 小时 ${rest} 分` : `${sign}${hours} 小时`;
  }
  return rest > 0 ? `${sign}${hours}h ${rest}m` : `${sign}${hours}h`;
}

export function formatMetricDelta(deltaMinutes: number, lang: Language): string {
  if (!Number.isFinite(deltaMinutes)) return "—";
  if (deltaMinutes > 0 && deltaMinutes < 1) return lang === "zh" ? "+<1 分钟" : "+<1 min";
  if (deltaMinutes < 0 && deltaMinutes > -1) return lang === "zh" ? "−<1 分钟" : "−<1 min";
  const rounded = Math.round(deltaMinutes);
  if (rounded === 0) return lang === "zh" ? "0 分钟" : "0 min";
  return (rounded > 0 ? "+" : "") + formatMetricMinutes(rounded, lang);
}
