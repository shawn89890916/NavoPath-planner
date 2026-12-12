import { describe, expect, it } from "vitest";
import { emptyLocalWorkspace, createLocalWorkspaceApi } from "./browserFallback";
import { getDefaultSettings } from "./defaultSettings";
import { isWorkspaceOutage, scopedWorkspaceSnapshot, storedWorkspaceAccount } from "./legacyWorkspace";

const accountId = "0a000000-0000-4000-a000-000000000001";
const secondId = "0a000000-0000-4000-a000-000000000002";

describe("local account continuity during an upgrade", () => {
  it("does not guess an account from cached keys or accept a profile without persisted session material", () => {
    expect(storedWorkspaceAccount(null)).toBeNull();
    expect(storedWorkspaceAccount("{bad")).toBeNull();
    expect(storedWorkspaceAccount(JSON.stringify({ user: { id: accountId } }))).toBeNull();
    expect(storedWorkspaceAccount(JSON.stringify({ user: { id: accountId }, access_token: "test", refresh_token: "test" }))).toBe(accountId);
  });

  it("falls back only for outages, not invalid credentials or permission failures", () => {
    expect(isWorkspaceOutage({ status: 402 })).toBe(true);
    expect(isWorkspaceOutage(new Error("exceed_egress_quota"))).toBe(true);
    expect(isWorkspaceOutage({ status: 503 })).toBe(true);
    expect(isWorkspaceOutage(new Error("Failed to fetch"))).toBe(true);
    for (const status of [400, 401, 403, 404, 422]) {
      expect(isWorkspaceOutage({ status, message: "temporarily unavailable" })).toBe(false);
    }
    expect(isWorkspaceOutage(new Error("Account changed while loading profile"))).toBe(false);
  });

  it("does not read another user's, guest, or broken backup", () => {
    const copy = { data: emptyLocalWorkspace(), settings: getDefaultSettings() };
    expect(scopedWorkspaceSnapshot(accountId, { ...copy, authUser: { id: accountId } })?.data).toEqual(copy.data);
    expect(scopedWorkspaceSnapshot(accountId, { ...copy, authUser: { id: secondId } })).toBeNull();
    expect(scopedWorkspaceSnapshot(accountId, { ...copy, authUser: null })).toBeNull();
    expect(scopedWorkspaceSnapshot(accountId, { ...copy, data: null, authUser: { id: accountId } })).toBeNull();
  });

  it("opens old records and keeps new guest data, offline edits and other accounts separate", async () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
    const base = emptyLocalWorkspace();
    const guest = createLocalWorkspaceApi(true, false, storage);
    await guest.saveData({ ...base, version: 3 });
    const copy = { data: { ...base, version: 5 }, settings: getDefaultSettings() };
    const offline = createLocalWorkspaceApi(true, false, storage, { accountId, copy });
    expect((await offline.getBootstrap!()).data?.version).toBe(5);
    expect((await offline.getAuthState!()).user).toBeNull();
    expect(offline.getRemoteRevision).toBeUndefined();
    await offline.saveData({ ...base, version: 7 });
    expect((await guest.getData()).version).toBe(3);
    expect((await createLocalWorkspaceApi(true, false, storage, { accountId, copy }).getData()).version).toBe(7);
    expect((await createLocalWorkspaceApi(true, false, storage, { accountId: secondId, copy }).getData()).version).toBe(5);
    expect(copy.data.version).toBe(5);
  });
});
