import { useCallback, useRef, useState } from "react";

export function readProjectFolds(storage: Pick<Storage, "getItem">, key: string, fallback: readonly string[] = []): Set<string> {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? "null");
    if (Array.isArray(value)) return new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0));
  } catch { /* Ignore unavailable or invalid local storage. */ }
  return new Set(fallback);
}

function withProjectFold(current: Set<string>, id: string, collapsed: boolean): Set<string> {
  if (current.has(id) === collapsed) return current;
  const next = new Set(current);
  if (collapsed) next.add(id);
  else next.delete(id);
  return next;
}

export function useProjectFoldPreferences(storage: Pick<Storage, "getItem" | "setItem">, key: string, fallback?: readonly string[]) {
  const [collapsed, setCollapsed] = useState(() => readProjectFolds(storage, key, fallback));
  const saved = useRef(collapsed);

  const setManualFold = useCallback((id: string, value: boolean) => {
    saved.current = withProjectFold(saved.current, id, value);
    try { storage.setItem(key, JSON.stringify([...saved.current])); } catch { /* Keep the in-session behavior. */ }
    setCollapsed((current) => withProjectFold(current, id, value));
  }, [key, storage]);

  const reveal = useCallback((id: string) => {
    setCollapsed((current) => withProjectFold(current, id, false));
  }, []);

  // Search and drag can reveal a branch for the current session without changing
  // the manual fold preference that should be restored after restarting.
  return { collapsed, setCollapsed, setManualFold, reveal };
}
