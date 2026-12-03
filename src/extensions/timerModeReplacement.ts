import { getFocusTimerPreset, getTimerMode, timerModeReplacement } from "./timers";

/** Keep the old clock registered until the replacement loads or the swap fails. */
export async function replaceTimerModeDuring<T>(id: string, activate: () => Promise<T>): Promise<T> {
  if (!getTimerMode(id) && !getFocusTimerPreset(id)) return activate();
  if (timerModeReplacement.id) throw new Error("A timer mode is already being replaced");
  timerModeReplacement.id = id;
  try { return await activate(); }
  finally {
    const release = timerModeReplacement.release;
    timerModeReplacement.id = undefined;
    timerModeReplacement.release = undefined;
    release?.();
  }
}
