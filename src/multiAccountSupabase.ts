import { createClient, type Session, type SupabaseClient, type User } from "@supabase/supabase-js";
import {
  accountCodeVerifierStorageKey,
  accountSessionStorageKey,
  removeStoredAccount,
  upsertStoredAccount,
} from "./accountManager";
import type { CloudAuthenticationApi } from "./browserFallback";

type AuthStorageLike = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};

export type MultiAccountPoolContext = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  cloudFetch: typeof fetch;
  supabase: SupabaseClient;
  authStorageKey: string;
  authSessionStorage: AuthStorageLike;
  authErrorMessage: (message: string) => string;
  publicUser: (user: User | null) => { id: string; email?: string } | null;
  getCachedUser: () => User | null | undefined;
  setCachedUser: (user: User | null) => void;
  setOfflineRecoveryAllowed: (allowed: boolean) => void;
  api: CloudAuthenticationApi;
};

export function createMultiAccountPool(ctx: MultiAccountPoolContext) {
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

  // Strictly sign in to an existing account — never silently register a mistyped email.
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
    const { data, error } = await isolatedClient.auth.signInWithPassword({ email, password });
    if (error) throw Object.assign(new Error(ctx.authErrorMessage(error.message)), { status: error.status });
    if (!data.user || !data.session) throw new Error("Missing session after authentication");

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
    return { user: ctx.publicUser(data.session.user) };
  };

  const signOutAccount: NonNullable<CloudAuthenticationApi["signOutAccount"]> = async (targetAccountId) => {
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

  return {
    mirrorSessionToAccountSlot,
    addAccount,
    switchAccount,
    signOutAccount,
  };
}
