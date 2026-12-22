import { createClient, type Session, type SupabaseClient, type User } from "@supabase/supabase-js";
import {
  accountCodeVerifierStorageKey,
  accountSessionStorageKey,
  removeStoredAccount,
  updateStoredAccountMeta,
  upsertStoredAccount,
} from "./accountManager";
import type { CloudAuthenticationApi } from "./browserFallback";
import type { PlannerData, Settings } from "./types";

type AuthStorageLike = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};

type ScopedProfile = {
  userId: string;
  data: PlannerData;
  settings: Settings;
  revision: number;
};

export type MultiAccountPoolContext = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  cloudFetch: typeof fetch;
  supabase: SupabaseClient;
  authStorageKey: string;
  authSessionStorage: AuthStorageLike;
  profileTable: string;
  now: () => string;
  emailConfirmationRedirectUrl: () => string;
  authErrorMessage: (message: string) => string;
  publicUser: (user: User | null) => { id: string; email?: string } | null;
  normalizeData: (data: PlannerData) => PlannerData;
  emptyCloudData: () => PlannerData;
  mergeSettings: (settings: unknown) => Settings;
  mergePlannerData: (local: PlannerData, remote: PlannerData) => PlannerData;
  retryTransientRequest: (
    call: () => any,
    options?: { retryNetworkFailures?: boolean; retryAuthRejection?: boolean },
  ) => Promise<any>;
  ensureProfile: (user: User, force?: boolean) => Promise<ScopedProfile>;
  getCachedUser: () => User | null | undefined;
  setCachedUser: (user: User | null) => void;
  setOfflineRecoveryAllowed: (allowed: boolean) => void;
  isAckSaveRpcSupported: () => boolean;
  api: CloudAuthenticationApi;
};

export function createMultiAccountPool(ctx: MultiAccountPoolContext) {
  const secondaryClients = new Map<string, SupabaseClient>();

  async function mirrorSessionToAccountSlot(session: Session | null | undefined, options: { setActive?: boolean } = {}) {
    if (!session?.user?.id) return;
    await ctx.authSessionStorage.setItem(
      accountSessionStorageKey(ctx.authStorageKey, session.user.id),
      JSON.stringify(session),
    );
    upsertStoredAccount(
      { id: session.user.id, email: session.user.email || "" },
      { setActive: options.setActive },
    );
  }

  async function requireSecondarySession(accountId: string): Promise<{ secondary: SupabaseClient }> {
    const cached = secondaryClients.get(accountId);
    if (cached) return { secondary: cached };
    const rawTarget = await ctx.authSessionStorage.getItem(accountSessionStorageKey(ctx.authStorageKey, accountId));
    if (!rawTarget) {
      throw new Error("该账号的登录状态已过期，请重新登录。");
    }
    let parsed: { access_token?: string; refresh_token?: string } | null = null;
    try {
      parsed = JSON.parse(rawTarget);
    } catch {
      parsed = null;
    }
    if (!parsed?.access_token || !parsed?.refresh_token) {
      throw new Error("该账号的登录状态已过期，请重新登录。");
    }
    const secondary = createClient(ctx.supabaseUrl, ctx.supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { fetch: ctx.cloudFetch },
    });
    if (typeof secondary.auth.setSession === "function") {
      const { data, error } = await secondary.auth.setSession({
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
      });
      if (error || !data.session?.user) {
        throw new Error(ctx.authErrorMessage(error?.message || "该账号的登录状态已过期，请重新登录。"));
      }
      await mirrorSessionToAccountSlot(data.session, { setActive: false });
    }
    secondaryClients.set(accountId, secondary);
    return { secondary };
  }

  const addAccount: NonNullable<CloudAuthenticationApi["addAccount"]> = async (email, password) => {
    const existingActive = ctx.getCachedUser();
    if (existingActive) {
      const currentSessionRes = await ctx.supabase.auth.getSession().catch(() => null);
      if (currentSessionRes?.data?.session) {
        await mirrorSessionToAccountSlot(currentSessionRes.data.session, { setActive: true });
      }
    }
    const isolatedClient = createClient(ctx.supabaseUrl, ctx.supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { fetch: ctx.cloudFetch },
    });
    const { submitPasswordAuth } = await import("./unifiedPasswordAuth");
    const outcome = await submitPasswordAuth(
      () => isolatedClient.auth.signInWithPassword({ email, password }),
      () => isolatedClient.auth.signUp({ email, password, options: { emailRedirectTo: ctx.emailConfirmationRedirectUrl() } }),
    );
    if (outcome.kind === "confirmation") return { needsEmailCheck: true };
    const { data, error } = outcome.result;
    if (error) throw Object.assign(new Error(ctx.authErrorMessage(error.message)), { status: error.status });
    if (outcome.kind === "signup" && !data.session) return { needsEmailCheck: true };
    if (!data.user || !data.session) throw new Error("Missing session after authentication");

    secondaryClients.delete(data.user.id);
    await mirrorSessionToAccountSlot(data.session, { setActive: !existingActive });
    if (!existingActive && typeof ctx.supabase.auth.setSession === "function") {
      await ctx.supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      ctx.setOfflineRecoveryAllowed(true);
      ctx.setCachedUser(data.user);
    }
    return { needsEmailCheck: false, user: ctx.publicUser(data.user) };
  };

  const switchAccount: NonNullable<CloudAuthenticationApi["switchAccount"]> = async (targetAccountId) => {
    const currentSessionRes = await ctx.supabase.auth.getSession().catch(() => null);
    if (currentSessionRes?.data?.session?.user?.id) {
      await mirrorSessionToAccountSlot(currentSessionRes.data.session, { setActive: false });
    }
    const rawTarget = await ctx.authSessionStorage.getItem(accountSessionStorageKey(ctx.authStorageKey, targetAccountId));
    if (!rawTarget) {
      throw new Error("该账号的登录状态已过期，请重新登录。");
    }
    let parsed: { access_token?: string; refresh_token?: string } | null = null;
    try {
      parsed = JSON.parse(rawTarget);
    } catch {
      parsed = null;
    }
    if (!parsed?.access_token || !parsed?.refresh_token) {
      throw new Error("该账号的登录状态已过期，请重新登录。");
    }
    if (typeof ctx.supabase.auth.setSession !== "function") {
      throw new Error("当前环境不支持切换账号。");
    }
    const { data, error } = await ctx.supabase.auth.setSession({
      access_token: parsed.access_token,
      refresh_token: parsed.refresh_token,
    });
    if (error || !data.session?.user) {
      throw new Error(ctx.authErrorMessage(error?.message || "该账号的登录状态已过期，请重新登录。"));
    }
    ctx.setOfflineRecoveryAllowed(true);
    ctx.setCachedUser(data.session.user);
    await mirrorSessionToAccountSlot(data.session, { setActive: true });
    secondaryClients.delete(targetAccountId);
    return { user: ctx.publicUser(data.session.user) };
  };

  const signOutAccount: NonNullable<CloudAuthenticationApi["signOutAccount"]> = async (targetAccountId) => {
    secondaryClients.delete(targetAccountId);
    await ctx.authSessionStorage.removeItem(accountSessionStorageKey(ctx.authStorageKey, targetAccountId));
    await ctx.authSessionStorage.removeItem(accountCodeVerifierStorageKey(ctx.authStorageKey, targetAccountId));
    const { nextActiveAccountId } = removeStoredAccount(targetAccountId);
    const isRemovingActive = ctx.getCachedUser()?.id === targetAccountId;
    if (!isRemovingActive) {
      return { switchedToAccountId: undefined };
    }
    if (nextActiveAccountId) {
      try {
        await switchAccount(nextActiveAccountId);
        return { switchedToAccountId: nextActiveAccountId };
      } catch {
        // Fall through to local sign-out if the remaining session expired.
      }
    }
    await ctx.api.signOut?.();
    return { switchedToAccountId: null };
  };

  const getSecondaryAccountWorkspace: NonNullable<CloudAuthenticationApi["getSecondaryAccountWorkspace"]> = async (accountId, options) => {
    const activeUser = ctx.getCachedUser();
    if (activeUser?.id === accountId) {
      const profile = await ctx.ensureProfile(activeUser, Boolean(options?.force));
      updateStoredAccountMeta(accountId, {
        displayName: profile.settings.displayName,
        avatarDataUrl: profile.settings.avatarDataUrl,
      });
      return { accountId, data: profile.data, settings: profile.settings, revision: profile.revision };
    }
    const { secondary } = await requireSecondarySession(accountId);
    const { data: row, error } = await ctx.retryTransientRequest(() => secondary
      .from(ctx.profileTable)
      .select("data, settings, revision")
      .eq("user_id", accountId)
      .maybeSingle(), { retryNetworkFailures: true });
    if (error) {
      throw new Error(`无法读取工作区数据：${error.message}`);
    }
    const normalizedData = row?.data ? ctx.normalizeData(row.data as PlannerData) : ctx.emptyCloudData();
    const normalizedSettings = row?.settings ? ctx.mergeSettings(row.settings) : ctx.mergeSettings({});
    updateStoredAccountMeta(accountId, {
      displayName: normalizedSettings.displayName,
      avatarDataUrl: normalizedSettings.avatarDataUrl,
    });
    return {
      accountId,
      data: normalizedData,
      settings: normalizedSettings,
      revision: Number(row?.revision || 0),
    };
  };

  const saveSecondaryAccountData: NonNullable<CloudAuthenticationApi["saveSecondaryAccountData"]> = async (accountId, nextDataInput) => {
    if (ctx.getCachedUser()?.id === accountId) {
      return ctx.api.saveData(nextDataInput);
    }
    const { secondary } = await requireSecondarySession(accountId);
    const normalizedIncoming = ctx.normalizeData({ ...nextDataInput, savedAt: ctx.now() });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data: row, error: fetchError } = await ctx.retryTransientRequest(() => secondary
        .from(ctx.profileTable)
        .select("data, settings, revision")
        .eq("user_id", accountId)
        .maybeSingle(), { retryNetworkFailures: true });
      if (fetchError) throw new Error(fetchError.message);
      const currentData = row?.data ? ctx.normalizeData(row.data as PlannerData) : ctx.emptyCloudData();
      const currentSettings = row?.settings ? ctx.mergeSettings(row.settings) : ctx.mergeSettings({});
      const currentRevision = Number(row?.revision || 0);
      const mergedData = ctx.mergePlannerData(currentData, normalizedIncoming);
      let rpcResult: any = null;
      if (ctx.isAckSaveRpcSupported()) {
        rpcResult = await ctx.retryTransientRequest(() => secondary.rpc("save_dayflow_profile_ack", {
          expected_revision: currentRevision,
          next_data: mergedData,
          next_settings: currentSettings,
        }), { retryNetworkFailures: true });
        const err = rpcResult?.error;
        if (err && (err.code === "PGRST202" || Number(err.status ?? err.statusCode) === 404 || /Could not find the function/i.test(err.message || ""))) {
          rpcResult = null;
        }
      }
      if (!rpcResult) {
        rpcResult = await ctx.retryTransientRequest(() => secondary.rpc("save_dayflow_profile", {
          expected_revision: currentRevision,
          next_data: mergedData,
          next_settings: currentSettings,
        }), { retryNetworkFailures: true });
      }
      const { data: rows, error } = rpcResult;
      if (!error && rows?.[0]) {
        return rows[0].data ? ctx.normalizeData(rows[0].data) : mergedData;
      }
      if (!/PROFILE_REVISION_CONFLICT|40001/i.test(error?.message || "") || attempt === 2) {
        throw new Error(error?.message || "Sync failed");
      }
    }
    throw new Error("Sync failed");
  };

  return {
    mirrorSessionToAccountSlot,
    addAccount,
    switchAccount,
    signOutAccount,
    getSecondaryAccountWorkspace,
    saveSecondaryAccountData,
  };
}
