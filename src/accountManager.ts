import type { StoredAccountSummary } from "./types";

const ACCOUNTS_STORAGE_KEY = "navopath.accounts.v1";
const ACCOUNTS_CHANGED_EVENT = "navopath:accounts-changed";
const MAX_STORED_ACCOUNTS = 8;

export const LOCAL_WORKSPACE_ID = "__local__";

export const WORKSPACE_ACCOUNT_COLORS = [
  "#584D3D",
  "#7EA172",
  "#D7816A",
  "#4A6FA5",
  "#8B6F8E",
  "#A68A5B",
] as const;

export interface AccountRegistryState {
  activeAccountId: string | null;
  accounts: StoredAccountSummary[];
}

function getStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // Private browsing or unavailable storage.
  }
  return null;
}

function notifyAccountsChanged(state: AccountRegistryState) {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(ACCOUNTS_CHANGED_EVENT, { detail: state }));
  }
}

export function subscribeAccountRegistry(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => undefined;
  window.addEventListener(ACCOUNTS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(ACCOUNTS_CHANGED_EVENT, listener);
}

export function accountSessionStorageKey(baseAuthStorageKey: string, userId: string): string {
  const prefix = baseAuthStorageKey.replace(/-auth-token$/i, "");
  return `${prefix}-acct-${userId}-auth-token`;
}

export function accountCodeVerifierStorageKey(baseAuthStorageKey: string, userId: string): string {
  const prefix = baseAuthStorageKey.replace(/-auth-token$/i, "");
  return `${prefix}-acct-${userId}-code-verifier`;
}

function normalizeSummary(raw: unknown, index: number): StoredAccountSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;
  const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
  const email = typeof candidate.email === "string" ? candidate.email.trim() : "";
  if (!id) return null;
  const now = new Date().toISOString();
  return {
    id,
    email,
    displayName: typeof candidate.displayName === "string" && candidate.displayName.trim() ? candidate.displayName.trim().slice(0, 64) : undefined,
    avatarDataUrl: typeof candidate.avatarDataUrl === "string" && candidate.avatarDataUrl.startsWith("data:image/") ? candidate.avatarDataUrl : undefined,
    label: typeof candidate.label === "string" && candidate.label.trim() ? candidate.label.trim().slice(0, 32) : undefined,
    color: typeof candidate.color === "string" && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(candidate.color.trim())
      ? candidate.color.trim()
      : WORKSPACE_ACCOUNT_COLORS[index % WORKSPACE_ACCOUNT_COLORS.length],
    addedAt: typeof candidate.addedAt === "string" ? candidate.addedAt : now,
    lastActiveAt: typeof candidate.lastActiveAt === "string" ? candidate.lastActiveAt : now,
  };
}

export function readAccountRegistry(): AccountRegistryState {
  const storage = getStorage();
  if (!storage) return { activeAccountId: null, accounts: [] };
  try {
    const parsed = JSON.parse(storage.getItem(ACCOUNTS_STORAGE_KEY) || "null") as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { activeAccountId: null, accounts: [] };
    }
    const rawList = Array.isArray(parsed.accounts) ? parsed.accounts : [];
    const seen = new Set<string>();
    const accounts: StoredAccountSummary[] = [];
    for (const item of rawList) {
      const normalized = normalizeSummary(item, accounts.length);
      if (!normalized || seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      accounts.push(normalized);
      if (accounts.length >= MAX_STORED_ACCOUNTS) break;
    }
    const activeRaw = typeof parsed.activeAccountId === "string" ? parsed.activeAccountId : null;
    const activeAccountId = activeRaw && seen.has(activeRaw) ? activeRaw : null;
    return { activeAccountId, accounts };
  } catch {
    return { activeAccountId: null, accounts: [] };
  }
}

export function writeAccountRegistry(state: AccountRegistryState): AccountRegistryState {
  const storage = getStorage();
  const seen = new Set<string>();
  const accounts = state.accounts
    .map((item, index) => normalizeSummary(item, index))
    .filter((item): item is StoredAccountSummary => Boolean(item) && !seen.has(item!.id) && Boolean(seen.add(item!.id)))
    .slice(0, MAX_STORED_ACCOUNTS);
  const next: AccountRegistryState = {
    activeAccountId: state.activeAccountId && seen.has(state.activeAccountId) ? state.activeAccountId : null,
    accounts,
  };
  try {
    storage?.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage write errors.
  }
  notifyAccountsChanged(next);
  return next;
}

export function upsertStoredAccount(
  account: { id: string; email?: string; displayName?: string; avatarDataUrl?: string; label?: string; color?: string },
  options: { setActive?: boolean } = {},
): AccountRegistryState {
  const id = account.id.trim();
  if (!id) return readAccountRegistry();
  const current = readAccountRegistry();
  const now = new Date().toISOString();
  const existingIndex = current.accounts.findIndex((item) => item.id === id);
  const nextAccounts = [...current.accounts];
  if (existingIndex >= 0) {
    const existing = nextAccounts[existingIndex];
    nextAccounts[existingIndex] = {
      ...existing,
      email: account.email?.trim() || existing.email,
      displayName: account.displayName !== undefined ? (account.displayName.trim() || undefined) : existing.displayName,
      avatarDataUrl: account.avatarDataUrl !== undefined ? (account.avatarDataUrl || undefined) : existing.avatarDataUrl,
      label: account.label !== undefined ? (account.label.trim() || undefined) : existing.label,
      color: account.color || existing.color,
      lastActiveAt: options.setActive ? now : existing.lastActiveAt,
    };
  } else {
    const usedColors = new Set(nextAccounts.map((item) => item.color?.toUpperCase()));
    const autoColor = account.color
      || WORKSPACE_ACCOUNT_COLORS.find((color) => !usedColors.has(color.toUpperCase()))
      || WORKSPACE_ACCOUNT_COLORS[nextAccounts.length % WORKSPACE_ACCOUNT_COLORS.length];
    nextAccounts.push({
      id,
      email: account.email?.trim() || "",
      displayName: account.displayName?.trim() || undefined,
      avatarDataUrl: account.avatarDataUrl || undefined,
      label: account.label?.trim() || undefined,
      color: autoColor,
      addedAt: now,
      lastActiveAt: now,
    });
  }
  return writeAccountRegistry({
    activeAccountId: options.setActive ? id : current.activeAccountId,
    accounts: nextAccounts,
  });
}

export function updateStoredAccountMeta(
  accountId: string,
  patch: Partial<Pick<StoredAccountSummary, "label" | "color" | "displayName" | "avatarDataUrl" | "email">>,
): AccountRegistryState {
  const current = readAccountRegistry();
  if (!current.accounts.some((item) => item.id === accountId)) return current;
  return writeAccountRegistry({
    ...current,
    accounts: current.accounts.map((item) => item.id === accountId
      ? {
          ...item,
          ...(patch.email !== undefined ? { email: patch.email.trim() || item.email } : {}),
          ...(patch.label !== undefined ? { label: patch.label.trim().slice(0, 32) || undefined } : {}),
          ...(patch.color !== undefined ? { color: patch.color || item.color } : {}),
          ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim().slice(0, 64) || undefined } : {}),
          ...(patch.avatarDataUrl !== undefined ? { avatarDataUrl: patch.avatarDataUrl || undefined } : {}),
        }
      : item),
  });
}

export function setActiveStoredAccountId(accountId: string | null): AccountRegistryState {
  const current = readAccountRegistry();
  const now = new Date().toISOString();
  return writeAccountRegistry({
    activeAccountId: accountId,
    accounts: current.accounts.map((item) => item.id === accountId ? { ...item, lastActiveAt: now } : item),
  });
}

export function removeStoredAccount(accountId: string): { nextActiveAccountId: string | null; state: AccountRegistryState } {
  const current = readAccountRegistry();
  const remaining = current.accounts.filter((item) => item.id !== accountId);
  const nextActiveAccountId = current.activeAccountId === accountId
    ? (remaining[0]?.id ?? null)
    : current.activeAccountId;
  const state = writeAccountRegistry({
    activeAccountId: nextActiveAccountId,
    accounts: remaining,
  });
  return { nextActiveAccountId, state };
}

export function accountDisplayTitle(account: Pick<StoredAccountSummary, "label" | "displayName" | "email">): string {
  if (account.label?.trim()) return account.label.trim();
  if (account.displayName?.trim() && account.displayName.trim() !== "NavoPath User") return account.displayName.trim();
  if (account.email?.trim()) return account.email.split("@")[0] || account.email;
  return "NavoPath";
}
