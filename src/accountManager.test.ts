import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  accountDisplayTitle,
  accountSessionStorageKey,
  readAccountRegistry,
  removeStoredAccount,
  setActiveStoredAccountId,
  updateStoredAccountMeta,
  upsertStoredAccount,
} from "./accountManager";

describe("multi-account registry", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    vi.stubGlobal("window", {
      localStorage,
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  it("generates account-scoped Supabase storage keys compatible with desktop safeStorage", () => {
    expect(accountSessionStorageKey("sb-abcdef-auth-token", "123e4567-e89b-12d3-a456-426614174000"))
      .toBe("sb-abcdef-acct-123e4567-e89b-12d3-a456-426614174000-auth-token");
  });

  it("tracks multiple simultaneous accounts, distinct colors, labels, and active fallback on removal", () => {
    upsertStoredAccount({ id: "acct-a", email: "personal@example.com", displayName: "Shawn" }, { setActive: true });
    upsertStoredAccount({ id: "acct-b", email: "work@example.com", label: "工作" }, { setActive: false });

    const state = readAccountRegistry();
    expect(state.activeAccountId).toBe("acct-a");
    expect(state.accounts).toHaveLength(2);
    expect(state.accounts[0].color).not.toBe(state.accounts[1].color);
    expect(accountDisplayTitle(state.accounts[0])).toBe("Shawn");
    expect(accountDisplayTitle(state.accounts[1])).toBe("工作");

    updateStoredAccountMeta("acct-a", { label: "个人" });
    expect(accountDisplayTitle(readAccountRegistry().accounts[0])).toBe("个人");

    setActiveStoredAccountId("acct-b");
    expect(readAccountRegistry().activeAccountId).toBe("acct-b");

    const afterRemove = removeStoredAccount("acct-b");
    expect(afterRemove.nextActiveAccountId).toBe("acct-a");
    expect(afterRemove.state.accounts).toHaveLength(1);
  });
});
