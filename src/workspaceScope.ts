// Reactive per-account workspace scope with persistent default preference.
// Supports in-window workspace switching without forcing a full page reload.
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const active = new Map<string, string>();
const listeners = new Set<() => void>();
let scopeVersion = 0;

const key = (user: string) => "navopath.active-space:" + user;

function normalizeSpaceId(id: string | null | undefined): string {
  if (typeof id !== "string") return "";
  const trimmed = id.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed : "";
}

function emitChange() {
  scopeVersion += 1;
  for (const listener of listeners) {
    try { listener(); } catch { /* ignore listener errors */ }
  }
}

export function selectedSpace(user: string): string {
  if (!active.has(user)) {
    let id = "";
    try { id = localStorage.getItem(key(user)) || ""; } catch { /* no persistent storage */ }
    active.set(user, normalizeSpaceId(id));
  }
  return active.get(user)!;
}

export function setSpace(user: string, id: string): string {
  const nextId = normalizeSpaceId(id);
  const previous = active.has(user) ? active.get(user)! : selectedSpace(user);
  try {
    if (nextId) localStorage.setItem(key(user), nextId);
    else localStorage.removeItem(key(user));
  } catch { /* no persistent storage */ }
  active.set(user, nextId);
  if (previous !== nextId) emitChange();
  return nextId;
}

export function subscribeSpace(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getSpaceVersion(): number {
  return scopeVersion;
}

export function workspaceScope(user: string, spaceId?: string): string {
  const id = spaceId !== undefined ? normalizeSpaceId(spaceId) : selectedSpace(user);
  return id ? user + ":" + id : user;
}
