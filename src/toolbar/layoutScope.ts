import { normalizeCustomization } from "./workspaceCustomizeModel";
import type { Settings, TaskPaneSide, ToolbarLayoutConfig } from "../types";
import { createDefaultToolbarLayout, isValidToolbarItemId, MAX_TOOLBAR_ITEMS } from "./toolbarModel";
import { getAppHeaderPlugins } from "../extensions/compactDock";
import { extensionService } from "../extensions/service";

export const LAYOUT_CHANGE_EVENT = "navopath:layout-change";

export type WorkspaceLayout = Pick<Settings, "taskPaneSide" | "toolbarLayout" | "taskPaneLayout" | "timelineLayout" | "showIntentFilterBar">;

export interface LocalLayoutSnapshot extends WorkspaceLayout {
  updatedAt: string;
}

export interface ResolvedWorkspaceLayout extends WorkspaceLayout {
  localOnly: boolean;
  taskPaneSide: TaskPaneSide;
  toolbarLayout?: ToolbarLayoutConfig;
}

function normalizeAccountScope(accountScope?: string | null): string {
  const trimmed = typeof accountScope === "string" ? accountScope.trim() : "";
  return trimmed || "local";
}

export function layoutLocalOnlyKey(accountScope?: string | null): string {
  return `navopath:layout-local-only:${normalizeAccountScope(accountScope)}`;
}

export function localLayoutSnapshotKey(accountScope?: string | null): string {
  return `navopath:local-layout:${normalizeAccountScope(accountScope)}`;
}

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function emitLayoutChange(accountScope?: string | null): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(LAYOUT_CHANGE_EVENT, {
      detail: { accountScope: normalizeAccountScope(accountScope) },
    }));
  } catch {
    // Ignore environments without CustomEvent support.
  }
}

function sanitizeToolbarLayout(value: unknown): ToolbarLayoutConfig | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== 1 || !Array.isArray(candidate.items)) return undefined;
  const items = candidate.items.filter(isValidToolbarItemId).slice(0, MAX_TOOLBAR_ITEMS);
  const hidden = Array.isArray(candidate.hidden)
    ? candidate.hidden.filter(isValidToolbarItemId).slice(0, MAX_TOOLBAR_ITEMS)
    : undefined;
  return hidden && hidden.length > 0 ? { version: 1, items, hidden } : { version: 1, items };
}

export function readLayoutLocalOnly(accountScope?: string | null): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    const raw = storage.getItem(layoutLocalOnlyKey(accountScope));
    return raw === "1" || raw === "true";
  } catch {
    return false;
  }
}

export function readLocalLayoutSnapshot(accountScope?: string | null): LocalLayoutSnapshot | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(localLayoutSnapshotKey(accountScope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const snapshot: LocalLayoutSnapshot = {
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date(0).toISOString(),
    };
    if (parsed.taskPaneSide === "left" || parsed.taskPaneSide === "right") {
      snapshot.taskPaneSide = parsed.taskPaneSide;
    }
    const toolbarLayout = sanitizeToolbarLayout(parsed.toolbarLayout);
    if (toolbarLayout) snapshot.toolbarLayout = toolbarLayout;
    return { ...snapshot, ...normalizeCustomization(parsed) };
  } catch {
    return null;
  }
}

export function writeLocalLayoutSnapshot(
  accountScope: string | null | undefined,
  patch: WorkspaceLayout,
  replace = false,
): LocalLayoutSnapshot {
  const existing = replace ? null : readLocalLayoutSnapshot(accountScope);
  const next: LocalLayoutSnapshot = {
    ...normalizeCustomization(existing ?? {}),
    ...normalizeCustomization(patch),
    updatedAt: new Date().toISOString(),
  };
  const taskPaneSide = patch.taskPaneSide !== undefined ? patch.taskPaneSide : existing?.taskPaneSide;
  if (taskPaneSide === "left" || taskPaneSide === "right") {
    next.taskPaneSide = taskPaneSide;
  }
  const toolbarLayout = patch.toolbarLayout !== undefined
    ? sanitizeToolbarLayout(patch.toolbarLayout)
    : existing?.toolbarLayout;
  if (toolbarLayout) {
    next.toolbarLayout = toolbarLayout;
  }
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(localLayoutSnapshotKey(accountScope), JSON.stringify(next));
    } catch {
      // Ignore quota/security failures gracefully.
    }
  }
  emitLayoutChange(accountScope);
  return next;
}

export function subscribeLocalLayout(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onChange = () => listener();
  window.addEventListener(LAYOUT_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(LAYOUT_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function resolveWorkspaceLayout(
  settings: WorkspaceLayout,
  accountScope?: string | null,
): ResolvedWorkspaceLayout {
  const localOnly = readLayoutLocalOnly(accountScope);
  if (localOnly) {
    const snapshot = readLocalLayoutSnapshot(accountScope);
    return {
      ...normalizeCustomization(snapshot ?? {}),
      localOnly: true,
      taskPaneSide: snapshot?.taskPaneSide === "right" ? "right" : "left",
      toolbarLayout: snapshot?.toolbarLayout,
    };
  }
  return {
    ...normalizeCustomization(settings),
    localOnly: false,
    taskPaneSide: settings.taskPaneSide === "right" ? "right" : "left",
    toolbarLayout: sanitizeToolbarLayout(settings.toolbarLayout),
  };
}

export function updateWorkspaceLayout(
  patch: Partial<WorkspaceLayout>,
  options: {
    accountScope?: string | null;
    saveSettings: (next: Partial<Settings>) => void | Promise<unknown>;
  },
): { localOnly: boolean; persisted: "local" | "cloud" } {
  const normalizedPatch: Partial<WorkspaceLayout> = normalizeCustomization(patch);
  if (patch.taskPaneSide === "left" || patch.taskPaneSide === "right") {
    normalizedPatch.taskPaneSide = patch.taskPaneSide;
  }
  if (patch.toolbarLayout !== undefined) {
    const sanitized = sanitizeToolbarLayout(patch.toolbarLayout);
    if (sanitized) normalizedPatch.toolbarLayout = sanitized;
  }

  if (readLayoutLocalOnly(options.accountScope)) {
    writeLocalLayoutSnapshot(options.accountScope, normalizedPatch);
    return { localOnly: true, persisted: "local" };
  }
  void options.saveSettings(normalizedPatch);
  return { localOnly: false, persisted: "cloud" };
}

export function setLayoutCloudSync(
  enabled: boolean,
  options: {
    accountScope?: string | null;
    currentSettings: WorkspaceLayout;
    hasCloudTaskPaneSide?: boolean;
    saveSettings: (next: Partial<Settings>) => void | Promise<unknown>;
  },
): { localOnly: boolean; pushedToCloud: Partial<WorkspaceLayout> | null } {
  const storage = getStorage();
  const flagKey = layoutLocalOnlyKey(options.accountScope);

  if (!enabled) {
    const snapshotPatch: WorkspaceLayout = {
      ...normalizeCustomization(options.currentSettings),
      taskPaneSide: options.currentSettings.taskPaneSide === "right" ? "right" : "left",
    };
    const sanitizedToolbar = sanitizeToolbarLayout(options.currentSettings.toolbarLayout);
    if (sanitizedToolbar) {
      snapshotPatch.toolbarLayout = sanitizedToolbar;
    }
    if (storage) {
      try {
        storage.setItem(flagKey, "1");
      } catch {
        // Ignore storage errors.
      }
    }
    writeLocalLayoutSnapshot(options.accountScope, snapshotPatch, true);
    return { localOnly: true, pushedToCloud: null };
  }

  const localSnapshot = readLocalLayoutSnapshot(options.accountScope);
  if (storage) {
    try {
      storage.removeItem(flagKey);
    } catch {
      // Ignore storage errors.
    }
  }

  const pushPatch: Partial<WorkspaceLayout> = {};
  const cloudHasToolbar = sanitizeToolbarLayout(options.currentSettings.toolbarLayout) !== undefined;
  const cloudHasTaskPaneSide = options.hasCloudTaskPaneSide ?? (options.currentSettings.taskPaneSide === "right");

  if (!cloudHasTaskPaneSide && localSnapshot?.taskPaneSide === "right") {
    pushPatch.taskPaneSide = localSnapshot.taskPaneSide;
  } else if (!cloudHasTaskPaneSide && options.currentSettings.taskPaneSide === undefined && localSnapshot?.taskPaneSide) {
    pushPatch.taskPaneSide = localSnapshot.taskPaneSide;
  }

  if (!cloudHasToolbar && localSnapshot?.toolbarLayout) {
    pushPatch.toolbarLayout = localSnapshot.toolbarLayout;
  }

  const cloud = normalizeCustomization(options.currentSettings);
  for (const [key, value] of Object.entries(normalizeCustomization(localSnapshot ?? {}))) {
    if (!(key in cloud)) Object.assign(pushPatch, { [key]: value });
  }

  const hasPush = Object.keys(pushPatch).length > 0;
  if (hasPush) {
    void options.saveSettings(pushPatch);
  }
  emitLayoutChange(options.accountScope);
  return { localOnly: false, pushedToCloud: hasPush ? pushPatch : null };
}

export function resetWorkspaceToolbarLayout(options: {
  accountScope?: string | null;
  saveSettings: (next: Partial<Settings>) => void | Promise<unknown>;
}): { localOnly: boolean; persisted: "local" | "cloud" } {
  const owners = [...getAppHeaderPlugins(extensionService.getSnapshot()).owners];
  return updateWorkspaceLayout({ toolbarLayout: createDefaultToolbarLayout(owners) }, options);
}
