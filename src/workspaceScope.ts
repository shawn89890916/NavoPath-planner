// Pin each open window to its own scope. Other windows can update the next launch
// preference without redirecting a pending save in this window.
const active = new Map<string, string>();
const key = (user: string) => "navopath.active-space:" + user;
export function selectedSpace(user: string) {
  if (!active.has(user)) {
    let id = "";
    try { id = localStorage.getItem(key(user)) || ""; } catch { /* no persistent storage */ }
    active.set(user, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ? id : "");
  }
  return active.get(user)!;
}
export function setSpace(user: string, id: string) {
  if (id) localStorage.setItem(key(user), id);
  else localStorage.removeItem(key(user));
  // Existing window stays pinned through beforeunload. Reload reads the new preference.
}
export function workspaceScope(user: string) {
  const id = selectedSpace(user);
  return id ? user + ":" + id : user;
}
