import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { isWorkspaceOutage, storedWorkspaceAccount } from "./legacyWorkspace";
import { submitPasswordAuth } from "./unifiedPasswordAuth";
import { createAuthSessionStorage } from "./authSessionStorage";
import { isPasswordRecoveryCallback } from "./passwordRecovery";
import { configureExtensionTransport, purgePrivatePackages } from "./extensions/transport";
import { configureProactiveAssistantClient } from "./proactiveAssistant";
import type { AiAction, CalendarFeedTokenMetadata, ExternalCalendarOccurrence, ExternalCalendarSource, McpTokenMetadata, PlannerApi, PlannerData, Settings } from "./types";
import { fallbackData, normalizeData, type CloudAuthenticationApi } from "./browserFallback";
import { getDefaultSettings, normalizeSettings } from "./defaultSettings";
import { mergePlannerData } from "./syncMerge";
import { mergeExtensionSettings } from "./extensions/packages";
import {
  accountCodeVerifierStorageKey,
  accountSessionStorageKey,
  removeStoredAccount,
  updateStoredAccountMeta,
  upsertStoredAccount,
} from "./accountManager";

const PROFILE_TABLE = "dayflow_profiles";

type ScopedProfile = {
  userId: string;
  data: PlannerData;
  settings: Settings;
  revision: number;
};

function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
}

function now() {
  return new Date().toISOString();
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function tokenMetadata(row: any): McpTokenMetadata {
  return { id: row.id, name: row.name, tokenPrefix: row.token_prefix, createdAt: row.created_at, lastUsedAt: row.last_used_at || undefined };
}

function calendarTokenMetadata(row: any): CalendarFeedTokenMetadata {
  return { id: row.id, tokenPrefix: row.token_prefix, createdAt: row.created_at, lastUsedAt: row.last_used_at || undefined };
}

function publicUser(user: User | null) {
  return user ? { id: user.id, email: user.email } : null;
}

function mergeSettings(settings: unknown): Settings {
  return normalizeSettings(settings);
}

function emptyCloudData(): PlannerData {
  return {
    version: 1,
    importedSeedVersion: "cloud-empty-v1",
    generatedAt: now(),
    goals: [],
    projects: [],
    tasks: [],
    timeEntries: [],
    longTasks: [],
    events: [],
    notes: [],
    drafts: [],
    chat: [],
    aiConversations: [],
    activeAiConversationId: undefined,
    aiMemories: [],
    scheduleTemplates: [],
    taskLayouts: {},
  };
}

function authErrorMessage(message: string) {
  const waitMatch = message.match(/after\s+(\d+)\s+seconds?/i);
  if (waitMatch) return `请求过于频繁，请在 ${waitMatch[1]} 秒后重试。`;
  if (/invalid login credentials/i.test(message)) return "邮箱或密码不正确。";
  if (/email not confirmed/i.test(message)) return "邮箱还没有完成确认，请先打开确认邮件中的链接。";
  if (/email link.*invalid|link.*expired|otp.*expired|token.*expired/i.test(message)) return "确认链接无效或已过期，请重新发送确认邮件。";
  if (/user already registered|already been registered|already exists/i.test(message)) return "这个邮箱已经注册过，请直接登录。";
  if (/password/i.test(message) && /weak|short|least/i.test(message)) return "密码强度不够，请至少使用 6 位字符。";
  if (/rate limit|security purposes/i.test(message)) return "请求过于频繁，请稍后再试。";
  return message || "账号请求失败，请稍后再试。";
}

type CloudRequestError = { message?: string; code?: string; status?: number; statusCode?: number };

function isAuthTokenRejected(error: CloudRequestError | string = "") {
  const message = typeof error === "string" ? error : error.message || "";
  const code = typeof error === "string" ? "" : error.code || "";
  const status = typeof error === "string" ? 0 : Number(error.status ?? error.statusCode ?? 0);
  return status === 401 || /^PGRST30[12]$/i.test(code) || /JWT/i.test(message);
}

function isRetryableProfileError(error: CloudRequestError | string = "", retryNetworkFailures = false) {
  const message = typeof error === "string" ? error : error.message || "";
  if (/schema cache|Could not query the database|time(?:d )?out|connection pool|temporarily|PGRST/i.test(message)) return true;
  if (!retryNetworkFailures) return false;
  const status = typeof error === "string" ? undefined : Number(error.status ?? error.statusCode);
  if ([408, 425, 429, 500, 502, 503, 504].includes(status || 0)) return true;
  const code = typeof error === "string" ? "" : error.code || "";
  return /^(?:08|57P0[123])/.test(code)
    || /failed to fetch|fetch failed|network error|network request failed|networkerror|load failed|connection (?:reset|closed|refused|timed out)|socket|econnreset|econnrefused|enetunreach|ehostunreach|eai_again|aborted|bad gateway|service unavailable/i.test(message);
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

// Mobile Safari can take several seconds to establish a fresh cross-origin
// connection to Supabase. Keep the request bounded, but leave enough room for
// a real profile payload to finish on a slow mobile route.
const CLOUD_REQUEST_TIMEOUT_MS = 15_000;

function emailConfirmationRedirectUrl() {
  const origin = window.location.origin;
  // Keep emails on the established auth callback while the new app domain rolls out.
  return new URL("/app?auth_callback=1", origin === "https://app.navopath.com" ? "https://navopath.com" : origin).toString();
}

function clearAuthCallbackUrl() {
  const url = new URL(window.location.href);
  const authKeys = ["auth_callback", "code", "token_hash", "type", "error", "error_code", "error_description"];
  authKeys.forEach((key) => url.searchParams.delete(key));
  if (url.hash && /access_token|refresh_token|error_description|type=signup/i.test(url.hash)) url.hash = "";
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
}

export function createSupabasePlannerApi(supabaseUrl: string, supabaseAnonKey: string): CloudAuthenticationApi {
  const desktopStorage = window.desktopApi?.authStorage;
  const authStorageKey = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  const authSessionStorage = createAuthSessionStorage(desktopStorage ?? window.localStorage, window.sessionStorage);
  const upstreamOrigin = new URL(supabaseUrl).origin;
  const pageUrl = new URL(window.location.href);
  const recoveryCallback = isPasswordRecoveryCallback(pageUrl);
  const useSameOriginProxy = pageUrl.protocol === "https:"
    && (pageUrl.hostname === "navopath.com"
      || pageUrl.hostname === "app.navopath.com"
      || pageUrl.hostname.endsWith(".navopath-xiaoyang.pages.dev"));
  // Capture the local identity before the SDK tries to refresh its session.
  const startupAccount = recoveryCallback ? Promise.resolve(null)
    : Promise.resolve().then(() => authSessionStorage.getItem(authStorageKey)).then(storedWorkspaceAccount, () => null);
  let startupAuthOutage = false;
  let notifyStartupOutage!: () => void;
  const startupOutage = new Promise<null>(resolve => { notifyStartupOutage = () => resolve(null); });
  const noteStartupOutage = () => { startupAuthOutage = true; notifyStartupOutage(); };
  let offlineRecoveryAllowed = !recoveryCallback;
  const nativeFetch = globalThis.fetch.bind(globalThis);
  const cloudFetch: typeof fetch = (input, init) => {
    const inputUrl = input instanceof Request ? input.url : input.toString();
    const requestUrl = new URL(inputUrl);
    let request: RequestInfo | URL = input;
    if (useSameOriginProxy && requestUrl.origin === upstreamOrigin) {
      requestUrl.protocol = pageUrl.protocol;
      requestUrl.host = pageUrl.host;
      requestUrl.pathname = `/api/supabase${requestUrl.pathname}`;
      request = input instanceof Request ? new Request(requestUrl, input) : requestUrl;
    }
    if (requestUrl.pathname.includes("/auth/v1/")) {
      const timeoutSignal = AbortSignal.timeout(CLOUD_REQUEST_TIMEOUT_MS);
      const signal = init?.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
      return nativeFetch(request, { ...init, signal }).then(response => {
        if (response.status === 402 && requestUrl.pathname.endsWith("/token")
          && requestUrl.searchParams.get("grant_type") === "refresh_token") {
          // Retain the existing session during a billing outage. The SDK
          // treats gateway outages as retryable, but removes a session on a hard 4xx.
          noteStartupOutage();
          return new Response(response.body, { status: 503, headers: response.headers });
        }
        return response;
      }, error => {
        if (requestUrl.searchParams.get("grant_type") === "refresh_token" && isWorkspaceOutage(error)) noteStartupOutage();
        throw error;
      });
    }
    return nativeFetch(request, init);
  };
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: !recoveryCallback,
      autoRefreshToken: !recoveryCallback,
      storageKey: recoveryCallback ? `${authStorageKey}-recovery` : authStorageKey,
      storage: recoveryCallback ? undefined : authSessionStorage,
    },
    global: { fetch: cloudFetch },
  });
  configureExtensionTransport(supabase);
  configureProactiveAssistantClient(supabase);
  let ackSaveRpcSupported = true;
  let recoveryVerified = false;
  let cachedUser: User | null | undefined;
  // Consent uses the direct Auth URL because the same-origin proxy does not
  // forward OAuth endpoints. Share session storage with the planner client.
  let oauthSupabase: SupabaseClient | null = null;
  const getOAuthSupabase = () => oauthSupabase ??= createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storageKey: authStorageKey,
      storage: authSessionStorage,
    },
  });
  let userPromise: Promise<User | null> | null = null;
  let authVersion = 0;
  let profileCache: ScopedProfile | null = null;
  let profilePromise: { userId: string; authVersion: number; value: Promise<ScopedProfile> } | null = null;

  const secondaryClients = new Map<string, SupabaseClient>();

  async function mirrorSessionToAccountSlot(session: { access_token?: string; refresh_token?: string; user?: User | null } | null | undefined, options: { setActive?: boolean } = {}) {
    if (recoveryCallback || !session?.user?.id) return;
    upsertStoredAccount({ id: session.user.id, email: session.user.email || "" }, options);
    if (!session.access_token || !session.refresh_token) return;
    try {
      const serialized = JSON.stringify(session);
      await authSessionStorage.setItem(accountSessionStorageKey(authStorageKey, session.user.id), serialized);
    } catch {
      // Never block active auth if mirroring to a secondary slot fails.
    }
  }

  function getSecondaryClient(accountId: string): SupabaseClient {
    const existing = secondaryClients.get(accountId);
    if (existing) return existing;
    const secondary = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: accountSessionStorageKey(authStorageKey, accountId),
        storage: authSessionStorage,
      },
      global: { fetch: cloudFetch },
    });
    secondaryClients.set(accountId, secondary);
    return secondary;
  }

  async function requireSecondarySession(accountId: string) {
    const secondary = getSecondaryClient(accountId);
    const { data, error } = await secondary.auth.getSession();
    if (error || !data.session) {
      throw new Error("该账号的登录状态已过期，请重新登录。");
    }
    let session = data.session;
    const expiresAtMs = typeof session.expires_at === "number" ? session.expires_at * 1000 : 0;
    if (expiresAtMs && expiresAtMs - Date.now() < 60_000 && typeof secondary.auth.refreshSession === "function") {
      const refreshed = await secondary.auth.refreshSession();
      if (!refreshed.error && refreshed.data.session) {
        session = refreshed.data.session;
      }
    }
    if (session.user?.id !== accountId) {
      throw new Error("该账号的登录状态已失效，请重新登录。");
    }
    return { secondary, session };
  }

  const setCachedUser = (user: User | null) => {
    const currentUserId = cachedUser?.id ?? null;
    const nextUserId = user?.id ?? null;
    if (cachedUser === undefined || currentUserId !== nextUserId) {
      authVersion += 1;
      profileCache = null;
      profilePromise = null;
    }
    cachedUser = user;
    userPromise = null;
  };
  const isCurrentAuth = (userId: string, version: number) =>
    authVersion === version && cachedUser?.id === userId;

  async function refreshSessionAfterAuthRejection() {
    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error || !data.session) return false;
      setCachedUser(data.session.user);
      void mirrorSessionToAccountSlot(data.session, { setActive: true });
      return true;
    } catch {
      return false;
    }
  }

  const initialAuthVersion = authVersion;
  void supabase.auth.getSession().then(({ data, error }) => {
    if (error && isWorkspaceOutage(error)) noteStartupOutage();
    if (authVersion === initialAuthVersion && cachedUser === undefined) {
      setCachedUser(data.session?.user ?? null);
      if (data.session) void mirrorSessionToAccountSlot(data.session, { setActive: true });
    }
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    setCachedUser(session?.user ?? null);
    if (session) void mirrorSessionToAccountSlot(session, { setActive: true });
  });

  async function getUser() {
    if (cachedUser !== undefined) return cachedUser;
    if (userPromise) return userPromise;
    const requestAuthVersion = authVersion;
    const pending = supabase.auth.getSession().then(({ data, error }) => {
      if (error && isWorkspaceOutage(error)) noteStartupOutage();
      if (authVersion !== requestAuthVersion) return cachedUser ?? null;
      if (error) {
        setCachedUser(null);
        return null;
      }
      setCachedUser(data.session?.user ?? null);
      return cachedUser ?? null;
    });
    userPromise = pending;
    try {
      return await pending;
    } finally {
      if (userPromise === pending) userPromise = null;
    }
  }

  async function requireUser() {
    const user = await getUser();
    if (!user) throw new Error("请先登录 NavoPath。");
    return user;
  }

  async function invokeEdgeFunction(name: string, body: unknown, signal?: AbortSignal) {
    await requireUser();
    const { data, error } = await supabase.functions.invoke(name, { body: body as Record<string, unknown>, signal });
    if (!error) return data;
    let payload: any = null;
    try { payload = error.context ? await error.context.clone().json() : null; } catch { payload = null; }
    const wrapped = new Error(payload?.error?.message || payload?.error || error.message || "Edge function failed") as Error & { payload?: unknown };
    wrapped.payload = payload;
    throw wrapped;
  }

  async function runCloudRequest(call: () => any) {
    const controller = new AbortController();
    let timeoutId = 0;
    const request = Promise.resolve().then(() => {
      const pending = call();
      return typeof pending?.abortSignal === "function" ? pending.abortSignal(controller.signal) : pending;
    }).catch((error) => ({ data: null, error: { message: error instanceof Error ? error.message : String(error) } }));
    const timeout = new Promise((resolve) => {
      timeoutId = window.setTimeout(() => {
        controller.abort();
        resolve({ data: null, error: { message: "Cloud request timed out. Please try again." } });
      }, CLOUD_REQUEST_TIMEOUT_MS);
    });
    try {
      return await Promise.race([request, timeout]);
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  async function retryTransientRequest(call: () => any, options: { retryNetworkFailures?: boolean; retryAuthRejection?: boolean } = {}) {
    let result: any;
    let authRecoveryAttempted = false;
    const maxAttempts = options.retryNetworkFailures ? 3 : 2;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      result = await runCloudRequest(call);
      if (!result.error) return result;
      if ((options.retryNetworkFailures || options.retryAuthRejection) && !authRecoveryAttempted && isAuthTokenRejected(result.error)) {
        authRecoveryAttempted = true;
        if (await refreshSessionAfterAuthRejection()) {
          continue;
        }
        return result;
      }
      if (!isRetryableProfileError(result.error, options.retryNetworkFailures)) return result;
      if (attempt < maxAttempts - 1) await wait(options.retryNetworkFailures ? 300 * (2 ** attempt) : 260);
    }
    return result;
  }

  async function ensureProfile(user: User, force = false) {
    const requestAuthVersion = authVersion;
    if (!force && profileCache?.userId === user.id) return profileCache;
    if (!force && profilePromise?.userId === user.id && profilePromise.authVersion === requestAuthVersion) {
      return profilePromise.value;
    }
    const remember = (profile: ScopedProfile) => {
      if (isCurrentAuth(user.id, requestAuthVersion)) profileCache = profile;
      return profile;
    };
    const pending = (async () => {
      const { data, error } = await retryTransientRequest(() => supabase
        .from(PROFILE_TABLE)
        .select("data, settings, revision")
        .eq("user_id", user.id)
        .maybeSingle(), { retryNetworkFailures: true });

      if (error) {
        throw Object.assign(new Error(`Cloud profile load failed: ${error.message}`), { status: error.status ?? error.statusCode });
      }
      if (data) {
        return remember({
          userId: user.id,
          data: normalizeData((data as any).data as PlannerData),
          settings: mergeSettings((data as any).settings),
          revision: Number((data as any).revision || 0),
        });
      }

      const initialData = emptyCloudData();
      const initialSettings = {
        ...getDefaultSettings(),
        onboardingVersion: 0,
        onboardingStep: "add" as const,
      };
      if (!isCurrentAuth(user.id, requestAuthVersion)) throw new Error("Account changed while loading profile");
      const { error: insertError } = await retryTransientRequest(() => supabase
        .from(PROFILE_TABLE)
        .insert({
          user_id: user.id,
          data: initialData,
          settings: initialSettings,
          created_at: now(),
          updated_at: now()
        }));

      if (insertError) {
        throw new Error(`Cloud profile create failed: ${insertError.message}`);
      }
      return remember({ userId: user.id, data: initialData, settings: initialSettings, revision: 0 });
    })();
    profilePromise = { userId: user.id, authVersion: requestAuthVersion, value: pending };
    try {
      return await pending;
    } finally {
      if (profilePromise?.value === pending) profilePromise = null;
    }
  }

  async function resolveCurrentProfileForWrite(user: User): Promise<ScopedProfile> {
    if (profileCache?.userId === user.id && profileCache.revision > 0) {
      const { data: revRow, error: revError } = await retryTransientRequest(() => supabase
        .from(PROFILE_TABLE)
        .select("revision")
        .eq("user_id", user.id)
        .maybeSingle(), { retryNetworkFailures: true });
      if (!revError && revRow && Number(revRow.revision || 0) === profileCache.revision) {
        return profileCache;
      }
    }
    return ensureProfile(user, true);
  }

  async function updateProfile(patch: { data?: PlannerData; settings?: Partial<Settings> }) {
    const user = await requireUser();
    const requestAuthVersion = authVersion;
    // Check lightweight revision before downloading the full profile JSON.
    // Only re-fetch full data/settings when another device bumped revision.
    let current = await resolveCurrentProfileForWrite(user);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (!isCurrentAuth(user.id, requestAuthVersion)) throw new Error("Account changed while syncing");
      const nextData = patch.data ? mergePlannerData(current.data, normalizeData(patch.data)) : current.data;
      const nextSettings = patch.settings ? mergeSettings(mergeExtensionSettings(current.settings, patch.settings)) : current.settings;
      let rpcResult: any = null;
      if (ackSaveRpcSupported) {
        rpcResult = await retryTransientRequest(() => supabase.rpc("save_dayflow_profile_ack", {
          expected_revision: current.revision,
          next_data: nextData,
          next_settings: nextSettings,
        }), { retryNetworkFailures: true });
        const err = rpcResult?.error;
        if (err && (
          err.code === "PGRST202"
          || Number(err.status ?? err.statusCode) === 404
          || /Could not find the function/i.test(err.message || "")
        )) {
          ackSaveRpcSupported = false;
          rpcResult = null;
        }
      }
      if (!rpcResult) {
        rpcResult = await retryTransientRequest(() => supabase.rpc("save_dayflow_profile", {
          expected_revision: current.revision,
          next_data: nextData,
          next_settings: nextSettings,
        }), { retryNetworkFailures: true });
      }
      const { data: rows, error } = rpcResult;
      if (!error && rows?.[0]) {
        if (!isCurrentAuth(user.id, requestAuthVersion)) throw new Error("Account changed while syncing");
        profileCache = {
          userId: user.id,
          data: rows[0].data ? normalizeData(rows[0].data) : nextData,
          settings: rows[0].settings ? mergeSettings(rows[0].settings) : nextSettings,
          revision: Number(rows[0].revision),
        };
        return profileCache;
      }
      if (!/PROFILE_REVISION_CONFLICT|40001/i.test(error?.message || "") || attempt === 2) throw new Error(error?.message || "Sync failed");
      if (profileCache?.userId === user.id) profileCache = null;
      current = await ensureProfile(user, true);
    }
    throw new Error("Sync failed");
  }

  const api: CloudAuthenticationApi = {
    checkCloudAvailability: async () => {
      try {
        // Auth rejects this cookieless, token-free request without accessing account data.
        const response = await cloudFetch(new URL("/auth/v1/user", upstreamOrigin), {
          method: "GET", headers: { apikey: supabaseAnonKey }, signal: AbortSignal.timeout(5_000),
          cache: "no-store", credentials: "omit",
        });
        return response.status !== 402 && response.status !== 429 && response.status < 500;
      } catch { return false; }
    },
    getAuthState: async () => ({
      mode: "cloud",
      user: publicUser(cachedUser ?? await Promise.race([getUser(), startupOutage])),
      configured: true
    }),

    getOfflineWorkspaceAccount: async () => {
      if (!offlineRecoveryAllowed) return null;
      if (cachedUser) return cachedUser.id;
      const account = startupAuthOutage ? await startupAccount : null;
      return offlineRecoveryAllowed && !cachedUser ? account : null;
    },

    getBootstrap: async (options?: { force?: boolean; cachedProfile?: { userId: string; data: PlannerData; settings: Settings; revision?: number } }) => {
      const user = await getUser();
      const auth = {
        mode: "cloud" as const,
        user: publicUser(user),
        configured: true
      };
      if (!user) return { auth, data: null, settings: null };
      const cached = options?.cachedProfile;
      if (cached?.userId === user.id && profileCache?.userId !== user.id) {
        profileCache = { userId: user.id, data: cached.data, settings: cached.settings, revision: cached.revision ?? 0 };
      }
      const profile = await ensureProfile(user, Boolean(options?.force));
      return { auth, data: profile.data, settings: profile.settings, revision: profile.revision };
    },

    getKnownRemoteRevision: () => profileCache?.revision,

    getRemoteRevision: async () => {
      const user = await requireUser();
      const { data: row, error } = await retryTransientRequest(() => supabase
        .from(PROFILE_TABLE)
        .select("revision")
        .eq("user_id", user.id)
        .maybeSingle(), { retryNetworkFailures: true });
      if (error) throw new Error(error.message);
      const revision = Number(row?.revision || 0);
      return Number.isFinite(revision) && revision >= 0 ? revision : undefined;
    },

    signUp: async (email, password) => {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: emailConfirmationRedirectUrl()
        }
      });
      if (error) throw new Error(authErrorMessage(error.message));
      setCachedUser(data.session?.user ?? null);
      if (data.user && data.session) await ensureProfile(data.user, true);
      return {
        user: publicUser(data.user),
        message: data.user && !data.session ? "注册成功。请检查邮箱完成确认后再登录。" : undefined,
        requiresEmailConfirmation: Boolean(data.user && !data.session),
        email
      };
    },

    signIn: async (email, password) => {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new Error(authErrorMessage(error.message));
      setCachedUser(data.user ?? null);
      if (data.session) await mirrorSessionToAccountSlot(data.session, { setActive: true });
      return { user: publicUser(data.user) };
    },

    submitPassword: async (email, password) => {
      const outcome = await submitPasswordAuth(
        () => supabase.auth.signInWithPassword({ email, password }),
        () => supabase.auth.signUp({ email, password, options: { emailRedirectTo: emailConfirmationRedirectUrl() } }),
      );
      if (outcome.kind === "confirmation") return { needsEmailCheck: true };
      const { data, error } = outcome.result;
      if (error) throw Object.assign(new Error(authErrorMessage(error.message)), { status: error.status });
      if (outcome.kind === "signup" && !data.session) return { needsEmailCheck: true };
      if (!data.user || !data.session) throw new Error("Missing session after authentication");
      offlineRecoveryAllowed = true;
      setCachedUser(data.user);
      await mirrorSessionToAccountSlot(data.session, { setActive: true });
      return { needsEmailCheck: false };
    },

    addAccount: async (email, password) => {
      // Preserve the active account's latest session in its slot before authenticating another account.
      const existingActive = cachedUser;
      if (existingActive) {
        const currentSessionRes = await supabase.auth.getSession().catch(() => null);
        if (currentSessionRes?.data?.session) {
          await mirrorSessionToAccountSlot(currentSessionRes.data.session, { setActive: true });
        }
      }
      // Authenticate through an ephemeral client so the active account's storage/session is never disturbed.
      const isolatedClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        global: { fetch: cloudFetch },
      });
      const outcome = await submitPasswordAuth(
        () => isolatedClient.auth.signInWithPassword({ email, password }),
        () => isolatedClient.auth.signUp({ email, password, options: { emailRedirectTo: emailConfirmationRedirectUrl() } }),
      );
      if (outcome.kind === "confirmation") return { needsEmailCheck: true };
      const { data, error } = outcome.result;
      if (error) throw Object.assign(new Error(authErrorMessage(error.message)), { status: error.status });
      if (outcome.kind === "signup" && !data.session) return { needsEmailCheck: true };
      if (!data.user || !data.session) throw new Error("Missing session after authentication");

      secondaryClients.delete(data.user.id);
      await mirrorSessionToAccountSlot(data.session, { setActive: !existingActive });
      if (!existingActive && typeof supabase.auth.setSession === "function") {
        await supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });
        offlineRecoveryAllowed = true;
        setCachedUser(data.user);
      }
      return { needsEmailCheck: false, user: publicUser(data.user) };
    },

    switchAccount: async (targetAccountId) => {
      const currentSessionRes = await supabase.auth.getSession().catch(() => null);
      if (currentSessionRes?.data?.session?.user?.id) {
        await mirrorSessionToAccountSlot(currentSessionRes.data.session, { setActive: false });
      }
      const rawTarget = await authSessionStorage.getItem(accountSessionStorageKey(authStorageKey, targetAccountId));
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
      if (typeof supabase.auth.setSession !== "function") {
        throw new Error("当前环境不支持切换账号。");
      }
      const { data, error } = await supabase.auth.setSession({
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
      });
      if (error || !data.session?.user) {
        throw new Error(authErrorMessage(error?.message || "该账号的登录状态已过期，请重新登录。"));
      }
      offlineRecoveryAllowed = true;
      setCachedUser(data.session.user);
      await mirrorSessionToAccountSlot(data.session, { setActive: true });
      secondaryClients.delete(targetAccountId);
      return { user: publicUser(data.session.user) };
    },

    signOutAccount: async (targetAccountId) => {
      secondaryClients.delete(targetAccountId);
      await authSessionStorage.removeItem(accountSessionStorageKey(authStorageKey, targetAccountId));
      await authSessionStorage.removeItem(accountCodeVerifierStorageKey(authStorageKey, targetAccountId));
      const { nextActiveAccountId } = removeStoredAccount(targetAccountId);
      const isRemovingActive = cachedUser?.id === targetAccountId;
      if (!isRemovingActive) {
        return { switchedToAccountId: undefined };
      }
      if (nextActiveAccountId) {
        try {
          await api.switchAccount!(nextActiveAccountId);
          return { switchedToAccountId: nextActiveAccountId };
        } catch {
          // Fall through to local sign-out if the remaining session expired.
        }
      }
      await api.signOut!();
      return { switchedToAccountId: null };
    },

    getSecondaryAccountWorkspace: async (accountId, options) => {
      if (cachedUser?.id === accountId) {
        const profile = await ensureProfile(cachedUser, Boolean(options?.force));
        updateStoredAccountMeta(accountId, {
          displayName: profile.settings.displayName,
          avatarDataUrl: profile.settings.avatarDataUrl,
        });
        return { accountId, data: profile.data, settings: profile.settings, revision: profile.revision };
      }
      const { secondary } = await requireSecondarySession(accountId);
      const { data: row, error } = await retryTransientRequest(() => secondary
        .from(PROFILE_TABLE)
        .select("data, settings, revision")
        .eq("user_id", accountId)
        .maybeSingle(), { retryNetworkFailures: true });
      if (error) {
        throw new Error(`无法读取工作区数据：${error.message}`);
      }
      const normalizedData = row?.data ? normalizeData(row.data as PlannerData) : emptyCloudData();
      const normalizedSettings = row?.settings ? mergeSettings(row.settings) : mergeSettings({});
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
    },

    saveSecondaryAccountData: async (accountId, nextDataInput) => {
      if (cachedUser?.id === accountId) {
        return api.saveData(nextDataInput);
      }
      const { secondary } = await requireSecondarySession(accountId);
      const normalizedIncoming = normalizeData({ ...nextDataInput, savedAt: now() });
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const { data: row, error: fetchError } = await retryTransientRequest(() => secondary
          .from(PROFILE_TABLE)
          .select("data, settings, revision")
          .eq("user_id", accountId)
          .maybeSingle(), { retryNetworkFailures: true });
        if (fetchError) throw new Error(fetchError.message);
        const currentData = row?.data ? normalizeData(row.data as PlannerData) : emptyCloudData();
        const currentSettings = row?.settings ? mergeSettings(row.settings) : mergeSettings({});
        const currentRevision = Number(row?.revision || 0);
        const mergedData = mergePlannerData(currentData, normalizedIncoming);
        let rpcResult: any = null;
        if (ackSaveRpcSupported) {
          rpcResult = await retryTransientRequest(() => secondary.rpc("save_dayflow_profile_ack", {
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
          rpcResult = await retryTransientRequest(() => secondary.rpc("save_dayflow_profile", {
            expected_revision: currentRevision,
            next_data: mergedData,
            next_settings: currentSettings,
          }), { retryNetworkFailures: true });
        }
        const { data: rows, error } = rpcResult;
        if (!error && rows?.[0]) {
          return rows[0].data ? normalizeData(rows[0].data) : mergedData;
        }
        if (!/PROFILE_REVISION_CONFLICT|40001/i.test(error?.message || "") || attempt === 2) {
          throw new Error(error?.message || "Sync failed");
        }
      }
      throw new Error("Sync failed");
    },

    getOAuthAuthorizationDetails: async (authorizationId) => {
      const oauthClient = getOAuthSupabase();
      const { error } = await oauthClient.auth.getUser();
      if (error) return { data: null, error };
      return oauthClient.auth.oauth.getAuthorizationDetails(authorizationId);
    },
    approveOAuthAuthorization: async (authorizationId) => {
      const oauthClient = getOAuthSupabase();
      const { error } = await oauthClient.auth.getUser();
      if (error) return { data: null, error };
      return oauthClient.auth.oauth.approveAuthorization(authorizationId);
    },
    denyOAuthAuthorization: async (authorizationId) => {
      const oauthClient = getOAuthSupabase();
      const { error } = await oauthClient.auth.getUser();
      if (error) return { data: null, error };
      return oauthClient.auth.oauth.denyAuthorization(authorizationId);
    },

    resendConfirmation: async (email) => {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: emailConfirmationRedirectUrl()
        }
      });
      if (error) throw new Error(authErrorMessage(error.message));
      return { message: "确认邮件已重新发送。" };
    },

    completeEmailConfirmation: async () => {
      try {
        const url = new URL(window.location.href);
        const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
        const errorDescription = url.searchParams.get("error_description")
          || hashParams.get("error_description")
          || url.searchParams.get("error_code")
          || hashParams.get("error_code");
        if (errorDescription) throw new Error(authErrorMessage(errorDescription));

        const code = url.searchParams.get("code");
        const tokenHash = url.searchParams.get("token_hash");
        const type = url.searchParams.get("type");
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw new Error(authErrorMessage(error.message));
        } else if (tokenHash && type) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: type as "signup" | "email"
          });
          if (error) throw new Error(authErrorMessage(error.message));
        }

        let sessionUser: User | null = null;
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const { data, error } = await supabase.auth.getSession();
          if (error) throw new Error(authErrorMessage(error.message));
          sessionUser = data.session?.user ?? null;
          if (sessionUser) {
            await mirrorSessionToAccountSlot(data.session, { setActive: true });
            break;
          }
          await new Promise((resolve) => window.setTimeout(resolve, 250));
        }

        setCachedUser(sessionUser);
        return {
          confirmed: Boolean(sessionUser),
          user: publicUser(sessionUser),
          message: sessionUser ? "邮箱确认成功，正在打开工作区。" : "邮箱可能已确认，请使用邮箱和密码登录。"
        };
      } finally {
        clearAuthCallbackUrl();
      }
    },

    signOut: async () => {
      const previousUserId = cachedUser?.id;
      offlineRecoveryAllowed = false;
      try {
        await supabase.auth.stopAutoRefresh();
      } catch {
        // Session removal below is the authoritative local sign-out step.
      }
      await authSessionStorage.removeItem(authStorageKey);
      await authSessionStorage.removeItem(`${authStorageKey}-code-verifier`);
      if (previousUserId) {
        secondaryClients.delete(previousUserId);
        await authSessionStorage.removeItem(accountSessionStorageKey(authStorageKey, previousUserId));
        await authSessionStorage.removeItem(accountCodeVerifierStorageKey(authStorageKey, previousUserId));
        removeStoredAccount(previousUserId);
      }
      setCachedUser(null);
      // With storage already cleared this normally stays local. Ignore a late
      // network error because the user's session is already removed here.
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    },

    deleteAccount: async () => {
      offlineRecoveryAllowed = false;
      await purgePrivatePackages();
      const { error } = await supabase.rpc("delete_own_account");
      if (error) throw new Error(error.message);
      setCachedUser(null);
      await supabase.auth.signOut({ scope: "local" });
    },

    sendPasswordResetEmail: async (email) => {
      const origin = window.desktopApi || pageUrl.hostname === "app.navopath.com" || !["https:", "http:"].includes(pageUrl.protocol)
        ? "https://navopath.com"
        : pageUrl.origin;
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: new URL("/app?auth_callback=recovery", origin).toString(),
      });
      if (error && error.code !== "user_not_found") throw error;
    },

    completePasswordRecovery: async () => {
      if (!recoveryCallback) return false;
      const fragment = new URLSearchParams(pageUrl.hash.slice(1));
      try {
        if (pageUrl.searchParams.has("error") || fragment.has("error") ||
            pageUrl.searchParams.has("error_code") || fragment.has("error_code")) return false;
        const tokenHash = pageUrl.searchParams.get("token_hash");
        if (tokenHash && pageUrl.searchParams.get("type") === "recovery") {
          const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
          recoveryVerified = !error && Boolean(data.session);
        } else if (fragment.get("type") === "recovery" && fragment.get("access_token") && fragment.get("refresh_token")) {
          // Supabase verifies the implicit callback during initialization.
          const { data, error } = await supabase.auth.getSession();
          recoveryVerified = !error && Boolean(data.session);
        }
        return recoveryVerified;
      } finally {
        window.history.replaceState(null, "", "/app?auth_callback=recovery");
      }
    },

    resetPassword: async (newPassword) => {
      if (!recoveryVerified) return false;
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session) return false;
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error?.status === 401 || error?.code === "session_not_found") return false;
      if (error) throw error;
      recoveryVerified = false;
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      return true;
    },

    getData: async () => {
      const user = await requireUser();
      return (await ensureProfile(user)).data;
    },

    saveData: async (data) => {
      const saved = normalizeData({ ...data, savedAt: now() });
      return (await updateProfile({ data: saved })).data;
    },

    applyActions: async (actions: AiAction[]) => {
      const data = await api.getData();
      const applied: Array<{ type: string; id: string; title: string }> = [];
      for (const action of actions) {
        if (action.type === "add_task" && action.title && action.dueDate) {
          const task: any = {
            id: uid("task"),
            title: action.title,
            dueDate: action.dueDate,
            category: action.category || "personal",
            priority: action.priority || "medium",
            notes: action.notes || "",
            goalId: action.goalId || "goal_admission",
            completed: false,
            subtasks: (action.subtasks || []).map((subtask) => ({
              id: uid("sub"),
              title: subtask.title,
              completed: false,
              done: false,
              order: 0,
              createdAt: now()
            })),
            createdAt: now(),
            updatedAt: now()
          };
          data.tasks.push(task);
          applied.push({ type: "add_task", id: task.id, title: task.title });
        }
        if (action.type === "add_note" && action.content) {
          const note = { id: uid("note"), content: action.content, createdAt: now(), tags: action.tags || [] };
          data.notes.push(note);
          applied.push({ type: "add_note", id: note.id, title: note.content.slice(0, 30) });
        }
        if (action.type === "add_memory" && action.content) {
          const memory = { id: uid("memory"), content: action.content, createdAt: now(), updatedAt: now(), tags: action.tags || [], source: "auto" as const };
          data.aiMemories = data.aiMemories || [];
          data.aiMemories.push(memory);
          applied.push({ type: "add_memory", id: memory.id, title: memory.content.slice(0, 30) });
        }
      }
      return { data: await api.saveData(data), applied };
    },

    resetSeed: async () => {
      const reset = fallbackData();
      return (await updateProfile({ data: reset })).data;
    },

    getSettings: async () => {
      const user = await requireUser();
      return (await ensureProfile(user)).settings;
    },

    saveSettings: async (settings) => {
      return (await updateProfile({ settings: { ...settings, hasApiKey: false, apiKeyPreview: "" } })).settings;
    },
    subscribeToRemoteChanges: (listener) => {
      let channel: ReturnType<typeof supabase.channel> | null = null;
      let disposed = false;
      // Production web traffic already uses the same-origin REST proxy. A
      // direct Supabase WebSocket is unreliable on some networks and can enter
      // a costly reconnect loop, so the lightweight foreground revision check
      // remains the production-web synchronization path.
      if (useSameOriginProxy) return () => { disposed = true; };
      void requireUser().then((user) => {
        if (disposed || cachedUser?.id !== user.id) return;
        let latestRevision = profileCache?.userId === user.id ? profileCache.revision : 0;
        const emitIfNewer = (row: any) => {
          if (!row?.data || !row?.settings || cachedUser?.id !== user.id) return;
          const nextRevision = Number(row.revision || 0);
          const cachedRevision = profileCache?.userId === user.id ? profileCache.revision : 0;
          const knownRevision = Math.max(latestRevision, cachedRevision);
          latestRevision = knownRevision;
          if (nextRevision <= knownRevision) return;
          const next = { userId: user.id, data: normalizeData(row.data), settings: mergeSettings(row.settings), revision: nextRevision };
          latestRevision = nextRevision;
          profileCache = next;
          listener({ data: next.data, settings: next.settings, revision: next.revision });
        };
        const reconcileAfterConnect = async () => {
          const { data: row, error } = await retryTransientRequest(() => supabase
            .from(PROFILE_TABLE)
            .select("data, settings, revision")
            .eq("user_id", user.id)
            .maybeSingle(), { retryNetworkFailures: true });
          if (!disposed && !error) emitIfNewer(row);
        };
        channel = supabase.channel(`dayflow-profile-${user.id}`)
          .on("postgres_changes", { event: "UPDATE", schema: "public", table: PROFILE_TABLE, filter: `user_id=eq.${user.id}` }, (payload) => {
            emitIfNewer(payload.new);
          })
          .subscribe((status) => {
            if (status === "SUBSCRIBED") void reconcileAfterConnect();
          });
      }).catch(() => undefined);
      return () => {
        disposed = true;
        if (channel) void supabase.removeChannel(channel);
      };
    },
    createSuperProductivityPairingCode: async (accountId) => {
      const user = await requireUser();
      if (user.id !== accountId) throw new Error("Extension account changed");
      const code = "nvp_sp_" + Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
      const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
      const codeHash = await sha256(code);
      const { error } = await retryTransientRequest(() => supabase.from("navopath_sp_pairing_codes").insert({ code_hash: codeHash, user_id: user.id, expires_at: expiresAt }));
      if (error) throw new Error(error.message || "Could not create pairing code");
      return { code, expiresAt };
    },
    requestSuperProductivitySync: async (accountId, path, method = "GET", body) => {
      // Only the fixed, account-authenticated sync API is exposed. No bearer is returned to plugins.
      if (!(/^\/state(?:\?(?:pairId=[0-9a-f-]{36}(?:&knownStateRevision=[0-9]{1,18})?|knownStateRevision=[0-9]{1,18}))?$/i.test(path) && method === "GET") &&
          !(/^\/(snapshot|confirm|resolve|restore|revoke|pause)$/.test(path) && method === "POST")) throw new Error("Invalid synchronization endpoint");
      const user = await requireUser();
      if (user.id !== accountId) throw new Error("Extension account changed");
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session || data.session.user.id !== accountId) throw new Error("Sign in to NavoPath to sync");
      const base = new URL(import.meta.env.VITE_MCP_ENDPOINT || "https://navopath-mcp.shawn89890916.workers.dev/mcp");
      const response = await fetch(new URL("/api/super-productivity" + path, base.origin), {
        method, headers: { Authorization: "Bearer " + data.session.access_token, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(20_000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || ("Synchronization request failed (" + response.status + ")"));
      return result;
    },
    listMcpTokens: async () => {
      await requireUser();
      const { data, error } = await retryTransientRequest(() => supabase.rpc("list_mcp_tokens"), { retryAuthRejection: true });
      if (error) throw new Error(error.message);
      return (data || []).map(tokenMetadata);
    },
    createMcpToken: async (name) => {
      await requireUser();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = `nvp_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
      const tokenDigest = await sha256(token);
      const { data, error } = await retryTransientRequest(() => supabase.rpc("create_mcp_token", {
        token_name: name.trim() || "MCP client",
        token_digest: tokenDigest,
        token_label_prefix: token.slice(0, 12),
      }), { retryAuthRejection: true });
      if (error) throw new Error(error.message);
      if (!data?.[0]?.id) {
        throw new Error("The server did not confirm saving this token. Please try again.");
      }
      return { token, metadata: tokenMetadata(data?.[0]) };
    },
    revokeMcpToken: async (id) => {
      await requireUser();
      const { error } = await retryTransientRequest(() => supabase.rpc("revoke_mcp_token", { token_id: id }), { retryAuthRejection: true });
      if (error) throw new Error(error.message);
    },
    listSyncBridgeStatuses: async () => (await import("./syncBridgeStatusApi")).listSyncBridgeStatuses(supabase, await requireUser()),
    getCalDavCredential: async () => {
      await requireUser();
      const { data, error } = await retryTransientRequest(() => supabase.rpc("get_caldav_credential"));
      if (error) throw new Error(error.message);
      return data?.[0] || null;
    },
    createCalDavCredential: async () => {
      await requireUser();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const password = "nvd_" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
      const digest = await sha256(password);
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const { data, error } = await retryTransientRequest(() => supabase.rpc("create_caldav_credential", {
        password_digest: digest,
        connection_timezone: timezone,
      }));
      if (error) throw new Error(error.message);
      if (!data?.[0]?.username) throw new Error("The server did not confirm the calendar password.");
      return { ...data[0], password };
    },
    revokeCalDavCredential: async () => {
      await requireUser();
      const { error } = await retryTransientRequest(() => supabase.rpc("revoke_caldav_credential"));
      if (error) throw new Error(error.message);
    },
    listCalendarFeedTokens: async () => {
      await requireUser();
      const { data, error } = await retryTransientRequest(() => supabase.rpc("list_calendar_feed_tokens"));
      if (error) throw new Error(error.message);
      return (data || []).map(calendarTokenMetadata);
    },
    getCalendarHistoryToken: async () => {
      const user = await requireUser();
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session || data.session.user.id !== user.id) throw new Error("Sign in to NavoPath");
      const endpoint = new URL(import.meta.env.VITE_MCP_ENDPOINT || "https://navopath.com");
      endpoint.pathname = endpoint.pathname.replace(/\/mcp\/?$/, "").replace(/\/$/, "") + "/calendar/history-link";
      endpoint.search = ""; endpoint.hash = "";
      const response = await fetch(endpoint, {
        method: "POST", headers: { Authorization: "Bearer " + data.session.access_token },
        signal: AbortSignal.timeout(20_000), cache: "no-store",
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || ("Calendar request failed (" + response.status + ")"));
      if (typeof result?.token !== "string" || !/^nvh_[0-9a-f-]{36}_[0-9a-f]{64}$/.test(result.token)) throw new Error("Invalid calendar history response");
      return result.token;
    },
    createCalendarFeedToken: async () => {
      await requireUser();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = `nvc_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
      const tokenDigest = await sha256(token);
      const { data, error } = await retryTransientRequest(() => supabase.rpc("create_calendar_feed_token", {
        token_digest: tokenDigest,
        token_label_prefix: token.slice(0, 12),
      }));
      if (error) throw new Error(error.message);
      return { token, metadata: calendarTokenMetadata(data?.[0]) };
    },
    revokeCalendarFeedToken: async (id) => {
      await requireUser();
      const { error } = await retryTransientRequest(() => supabase.rpc("revoke_calendar_feed_token", { token_id: id }));
      if (error) throw new Error(error.message);
    },
    invokeEdgeFunction,
    listExternalCalendars: async (range) => {
      const payload = await invokeEdgeFunction("external-calendar", { op: "list", ...(range || {}) }) as { sources?: ExternalCalendarSource[]; occurrences?: ExternalCalendarOccurrence[] };
      return { sources: payload.sources || [], occurrences: payload.occurrences || [] };
    },
    connectExternalCalendar: async (input) => {
      const payload = await invokeEdgeFunction("external-calendar", { op: "connect", ...input }) as { source: ExternalCalendarSource; occurrenceCount?: number };
      return { source: payload.source, occurrenceCount: Number(payload.occurrenceCount || 0) };
    },
    refreshExternalCalendar: async (sourceId, force = false) => {
      const payload = await invokeEdgeFunction("external-calendar", { op: "refresh", sourceId, force }) as { source: ExternalCalendarSource };
      return payload.source;
    },
    removeExternalCalendar: async (sourceId) => {
      await invokeEdgeFunction("external-calendar", { op: "remove", sourceId });
    },

    selectBackgroundImage: async () => ({ path: "" }),
  };

  return api;
}
