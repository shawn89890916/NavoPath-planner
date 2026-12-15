import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyLocalWorkspace } from "./browserFallback";
import { createDesktopSignupController, createDesktopSignupStorage, DESKTOP_EMAIL_CONFIRMATION_URL, prepareInitialDeviceUpload } from "./desktopCloudSignup";
import { cloudEmailCallback } from "./desktopCloudConfig";
import type { PlannerData } from "./types";

const task = { id: "task-local", title: "Keep this plan", createdAt: "2026-12-15T01:00:00Z", updatedAt: "2026-12-15T01:00:00Z" } as PlannerData["tasks"][number];
const cloud = () => ({ ...emptyLocalWorkspace(), importedSeedVersion: "cloud-empty-v1" });
const device = () => ({ ...emptyLocalWorkspace(), tasks: [task] });

describe("desktop cloud registration", () => {
  it("only automatically merges into an untouched empty cloud workspace", () => {
    expect(prepareInitialDeviceUpload(cloud(), 0, device())?.tasks.map(t => t.id)).toEqual([task.id]);
    expect(prepareInitialDeviceUpload(cloud(), 1, device())).toBeNull();
    expect(prepareInitialDeviceUpload({ ...cloud(), tasks: [task] }, 0, device())).toBeNull();
    expect(prepareInitialDeviceUpload({ ...cloud(), sync: { deleted: { "tasks:old": "2026-12-15T01:00:00Z" } } }, 0, device())).toBeNull();
    expect(prepareInitialDeviceUpload(cloud(), 0, emptyLocalWorkspace())).toBeNull();
    expect(prepareInitialDeviceUpload(emptyLocalWorkspace(), 0, device())).toBeNull();
  });

  it("does not import local deletions or device plugin settings on sign-up", () => {
    const local = { ...device(), sync: { deleted: { "tasks:old": "2026-12-15T01:00:00Z" } }, pluginConfigs: { test: { enabled: true } } };
    const next = prepareInitialDeviceUpload(cloud(), 0, local);
    expect(next?.sync?.deleted ?? {}).toEqual({});
    expect(next?.pluginConfigs ?? {}).toEqual({});
    expect(local.tasks).toHaveLength(1);
  });

  it("persists only the attempt and verifier, not temporary SDK auth sessions", async () => {
    const backing = new Map<string, string>();
    const make = () => createDesktopSignupStorage({
      getItem: key => backing.get(key) ?? null,
      setItem: (key, value) => { backing.set(key, value); },
      removeItem: key => { backing.delete(key); },
    }, "sb-ref-auth-token");
    const first = make();
    await first.setAttempt("fresh-account", " TEST@example.com ");
    await first.isolated.setItem(first.storageKey, "temporary-session");
    await first.isolated.setItem(first.storageKey + "-abc-code-verifier", "pkce");
    const reopened = make();
    expect(await reopened.getAttempt()).toMatchObject({ userId: "fresh-account", email: "test@example.com" });
    expect(await reopened.isolated.getItem(reopened.storageKey)).toBeNull();
    expect(await reopened.isolated.getItem(reopened.storageKey + "-abc-code-verifier")).toBe("pkce");
    expect([...backing.values()]).not.toContain("temporary-session");
  });

  it("keeps web confirmation on the original web origin", () => {
    expect(DESKTOP_EMAIL_CONFIRMATION_URL).toBe("navopath://auth/confirm");
    expect(cloudEmailCallback(new URL("https://app.navopath.com/app"), "https://new.supabase.co", false, "1"))
      .toBe("https://app.navopath.com/app?auth_callback=1");
  });
});

afterEach(() => vi.unstubAllGlobals());

function desktopFixture({ offlineCopy = false, differentAccount = false } = {}) {
  const state = new Map<string, string>();
  const user = { id: "test-id", email: "test@example.com", identities: [{ provider: "email" }] };
  const tokens = { access_token: "test-access", refresh_token: "test-refresh" };
  const signUp = vi.fn(async () => ({ data: { user, session: null }, error: null }));
  const exchangeCodeForSession = vi.fn(async () => ({
    data: { user: differentAccount ? { ...user, id: "other-id" } : user, session: tokens }, error: null,
  }));
  const getSession = vi.fn(async () => ({ data: { session: null }, error: null }));
  const setSession = vi.fn(async () => ({ data: { user }, error: null }));
  const seed = vi.fn(async () => true);
  vi.stubGlobal("window", { plannerApi: {
    offlineWorkspaceAccount: offlineCopy ? "old-account" : undefined,
    getAuthState: async () => ({ mode: "local" }),
  } });
  const controller = createDesktopSignupController({
    accountStorage: {
      getItem: k => state.get(k) ?? null,
      setItem: (k, v) => { state.set(k, v); },
      removeItem: k => { state.delete(k); },
    },
    authKey: "sb-ref-auth-token",
    primary: { auth: { getSession, setSession } } as never,
    createTemporaryClient: () => ({ auth: { signUp, exchangeCodeForSession } } as never),
    onSession: vi.fn(), seed,
  });
  return { controller, seed, signUp, getSession, setSession, tokens };
}

it("signs the new account into desktop only after a matching confirmation", async () => {
  const f = desktopFixture();
  await f.controller.signup("test@example.com", "example");
  expect(f.signUp).toHaveBeenCalledWith({
    email: "test@example.com", password: "example", options: { emailRedirectTo: DESKTOP_EMAIL_CONFIRMATION_URL },
  });
  expect(f.setSession).not.toHaveBeenCalled();
  await expect(f.controller.confirm("one-time-code", device())).resolves.toEqual({ accountId: "test-id", importedLocal: true });
  expect(f.setSession).toHaveBeenCalledOnce();
  expect(f.setSession).toHaveBeenCalledWith(f.tokens);
  expect(f.seed).toHaveBeenCalledOnce();
  await expect(f.controller.confirm("duplicate-code", device())).rejects.toThrow(/original signed-out registration/);
});

it("cannot switch accounts, and never seeds a new account from another account's offline copy", async () => {
  const different = desktopFixture({ differentAccount: true });
  await different.controller.signup("test@example.com", "example");
  await expect(different.controller.confirm("wrong-account-code", device())).rejects.toThrow(/matched/);
  expect(different.setSession).not.toHaveBeenCalled();
  expect(different.seed).not.toHaveBeenCalled();
  const old = desktopFixture({ offlineCopy: true });
  await old.controller.signup("test@example.com", "example");
  await expect(old.controller.confirm("matching-code", device())).resolves.toEqual({ accountId: "test-id", importedLocal: false });
  expect(old.seed).not.toHaveBeenCalled();
});
