import { getFocusTimerPreset, getTimerMode, timerModeReplacement } from "./timers";

/** Keep the old clock registered until the replacement loads or the swap fails. */
export async function replaceTimerModeDuring<T>(id: string | string[], activate: () => Promise<T>): Promise<T> {
  const ids = (Array.isArray(id) ? id : [id]).filter(key => getTimerMode(key) || getFocusTimerPreset(key));
  if (!ids.length) return activate();
  if (timerModeReplacement.size) throw new Error("A timer mode is already being replaced");
  ids.forEach(key => timerModeReplacement.set(key, undefined));
  try { return await activate(); }
  finally {
    const releases = [...timerModeReplacement.values()];
    timerModeReplacement.clear();
    releases.forEach(release => release?.());
  }
}
