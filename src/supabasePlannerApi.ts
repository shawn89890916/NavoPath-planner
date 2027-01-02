import { setNoticeClient } from "./noticeHistory";
import { selectedSpace } from "./workspaceScope";
import { connectionGateway } from "./connectionGateway";
import { canManageChatGptMcpInApp, configuredChatGptMcp, createChatGptMcpActions } from "./mcpChatGptConnection";
import { cloudEmailCallback, publishedDesktopCloud } from "./desktopCloudConfig";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { isWorkspaceOutage, storedWorkspaceAccount } from "./legacyWorkspace";
import { createAuthSessionStorage } from "./authSessionStorage";
import { isPasswordRecoveryCallback } from "./passwordRecovery";
import { configureExtensionTransport, purgePrivatePackages } from "./extensions/transport";
import { configureProactiveAssistantClient } from "./proactiveAssistantClient";
import type { ExternalCalendarOccurrence, ExternalCalendarSource, PlannerApi, PlannerData, Settings } from "./types";
import { normalizeData, type CloudAuthenticationApi } from "./browserFallback";
import { detectSystemLanguage } from "./i18n";
import { getDefaultSettings, normalizeSettings } from "./defaultSettings";
import { ONBOARDING_START } from "./onboarding";
import { mergePlannerData } from "./syncMerge";
import { mergeExtensionSettings } from "./extensions/packages";

const PROFILE_TABLE = "dayflow_profiles";

type ScopedProfile = {
  userId: string;
  data: PlannerData;
  settings: Settings;
  revision: number;
};

function now() {
  return new Date().toISOString();
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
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

function clearAuthCallbackUrl() {
  const url = new URL(window.location.href);
  const authKeys = ["auth_callback", "code", "token_hash", "type", "error", "error_code", "error_description"];
  authKeys.forEach((key) => url.searchParams.delete(key));
  if (url.hash && /access_token|refresh_token|error_description|type=signup/i.test(url.hash)) url.hash = "";
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
}

export function createSupabasePlannerApi(supabaseUrl: string, supabaseAnonKey: string): CloudAuthenticationApi {
  const gateway = connectionGateway(supabaseUrl, import.meta.env.VITE_MCP_ENDPOINT);
  const desktopStorage = window.desktopApi?.authStorage;
  const authStorageKey = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  const authSessionStorage = createAuthSessionStorage(desktopStorage ?? window.localStorage, window.sessionStorage);
  const upstreamOrigin = new URL(supabaseUrl).origin;
  const pageUrl = new URL(window.location.href);
  const desktop = window.desktopApi?.isDesktop?.() === true;
  const emailConfirmationRedirectUrl = () => cloudEmailCallback(pageUrl, upstreamOrigin, desktop, "1");
  const recoveryCallback = isPasswordRecoveryCallback(pageUrl);
  const useSameOriginProxy = pageUrl.protocol === "https:"
    && (pageUrl.hostname === "navopath.com"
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
  const nativeEmail = desktop && desktopStorage && upstreamOrigin === publishedDesktopCloud.origin
    && Boolean(window.desktopApi?.takeDesktopAuthCode);
  let nativeSignup: Promise<ReturnType<typeof import("./desktopCloudSignup").createDesktopSignupController>> | undefined;
  const getNativeSignup = () => nativeSignup ??= import("./desktopCloudSignup").then(({ createDesktopSignupController }) =>
    createDesktopSignupController({
      accountStorage: desktopStorage!, authKey: authStorageKey, primary: supabase,
      onSession: (user) => setCachedUser(user), seed: importPristineDeviceWorkspace,
      createTemporaryClient: (storageKey, storage) => createClient(supabaseUrl, supabaseAnonKey, {
        auth: { flowType: "pkce", persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storageKey, storage },
        global: { fetch: cloudFetch },
      }),
    }));
  setNoticeClient(supabase);
  configureExtensionTransport(supabase);
  configureProactiveAssistantClient(supabase);
  let ackSaveRpcSupported = true;
  let unifiedWorkspaceAckRpcSupported = true;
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
  const scopeKey = (userId: string, spaceId: string) => `${userId}:${spaceId || "default"}`;
  const profileCache = new Map<string, ScopedProfile>();
  const profilePromise = new Map<string, { authVersion: number; value: Promise<ScopedProfile> }>();

  const resetOAuthClient = () => {
    if (!oauthSupabase) return;
    const stale = oauthSupabase;
    oauthSupabase = null;
    void Promise.resolve(stale.auth.stopAutoRefresh?.()).catch(() => undefined);
  };

  const setCachedUser = (user: User | null) => {
    const currentUserId = cachedUser?.id ?? null;
    const nextUserId = user?.id ?? null;
    if (cachedUser === undefined || currentUserId !== nextUserId) {
      authVersion += 1;
      profileCache.clear();
      profilePromise.clear();
      if (cachedUser !== undefined && currentUserId !== nextUserId) {
        resetOAuthClient();
      }
    }
    cachedUser = user;
    userPromise = null;
  };
  const isCurrentAuth = (userId: string, version: number) =>
    authVersion === version && cachedUser?.id === userId;
  const isCurrentScope = (userId: string, spaceId: string, version: number) =>
    isCurrentAuth(userId, version) && selectedSpace(userId) === spaceId;

  async function refreshSessionAfterAuthRejection() {
    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error || !data.session) return false;
      setCachedUser(data.session.user);
      return true;
    } catch {
      return false;
    }
  }

  let multiAccountPool: Promise<ReturnType<typeof import("./multiAccountSupabase").createMultiAccountPool>> | undefined;
  const getMultiAccountPool = () => multiAccountPool ??= import("./multiAccountSupabase").then(({ createMultiAccountPool }) =>
    createMultiAccountPool({
      supabaseUrl,
      supabaseAnonKey,
      cloudFetch,
      supabase,
      authStorageKey,
      authSessionStorage,
      authErrorMessage,
      publicUser,
      getCachedUser: () => cachedUser,
      setCachedUser,
      setOfflineRecoveryAllowed: (allowed) => { offlineRecoveryAllowed = allowed; },
      api,
    }));
  const mirrorActiveSession = (session: Parameters<ReturnType<typeof import("./multiAccountSupabase").createMultiAccountPool>["mirrorSessionToAccountSlot"]>[0], setActive = true) => {
    if (!session?.user?.id || !session?.access_token) return Promise.resolve();
    return getMultiAccountPool().then((pool) => pool.mirrorSessionToAccountSlot(session, { setActive })).catch(() => undefined);
  };

  const initialAuthVersion = authVersion;
  void supabase.auth.getSession().then(({ data, error }) => {
    if (error && isWorkspaceOutage(error)) noteStartupOutage();
    if (authVersion === initialAuthVersion && cachedUser === undefined) {
      setCachedUser(data.session?.user ?? null);
    }
    if (data.session) void mirrorActiveSession(data.session, true);
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    setCachedUser(session?.user ?? null);
    if (session) void mirrorActiveSession(session, true);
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
    const req = body as Record<string, any> | null;
    if (name === "ai-assistant" && req?.mode === "transcribe" && !req.providerConfig?.apiKey && gateway.mcpEndpoint) {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (token) {
        try {
          const { transcribeVoice } = await import("./transcribeVoice");
          const result = await transcribeVoice(gateway.mcpEndpoint, token, req, signal);
          if (result) return result;
        } catch {
          if (signal?.aborted) throw new DOMException("aborted", "AbortError");
        }
      }
    }
    const user = await requireUser();
    const space = selectedSpace(user.id);
    if (space && name === "ai-assistant") body = { ...(body as object), workspaceId: space };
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

  function profileQuery<T extends string>(uid: string, fields: T, spaceId = selectedSpace(uid)) {
    const query = supabase.from(spaceId ? "navopath_workspaces" : PROFILE_TABLE).select(fields).eq("user_id", uid);
    return spaceId ? query.eq("id", spaceId) : query;
  }

  async function ensureProfile(user: User, force = false, spaceId = selectedSpace(user.id)) {
    const requestAuthVersion = authVersion;
    const key = scopeKey(user.id, spaceId);
    const cached = profileCache.get(key);
    if (!force && cached) return cached;
    const inflight = profilePromise.get(key);
    if (!force && inflight && inflight.authVersion === requestAuthVersion) {
      return inflight.value;
    }
    const remember = (profile: ScopedProfile) => {
      if (isCurrentScope(user.id, spaceId, requestAuthVersion)) profileCache.set(key, profile);
      return profile;
    };
    const pending = (async () => {
      const { data, error } = await retryTransientRequest(() => profileQuery(user.id, "data, settings, revision", spaceId)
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

      if (spaceId) throw new Error("Workspace unavailable");
      const initialData = emptyCloudData();
      const systemLang = detectSystemLanguage();
      const initialSettings: Settings = {
        ...getDefaultSettings(),
        language: systemLang,
        weekStartsOn: systemLang === "zh" ? 1 : 0,
        ...ONBOARDING_START,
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
    profilePromise.set(key, { authVersion: requestAuthVersion, value: pending });
    try {
      return await pending;
    } finally {
      if (profilePromise.get(key)?.value === pending) profilePromise.delete(key);
    }
  }

  async function resolveCurrentProfileForWrite(user: User, spaceId = selectedSpace(user.id)): Promise<ScopedProfile> {
    const key = scopeKey(user.id, spaceId);
    const cached = profileCache.get(key);
    if (cached && cached.revision > 0) {
      const { data: revRow, error: revError } = await retryTransientRequest(() => profileQuery(user.id, "revision", spaceId)
        .maybeSingle(), { retryNetworkFailures: true });
      if (revError) throw revError;
      if (revRow && Number(revRow.revision || 0) === cached.revision) {
        return cached;
      }
    }
    return ensureProfile(user, true, spaceId);
  }

  async function updateProfile(patch: { data?: PlannerData; settings?: Partial<Settings> }) {
    const user = await requireUser();
    const requestAuthVersion = authVersion;
    const space = selectedSpace(user.id);
    const key = scopeKey(user.id, space);
    // Check lightweight revision before downloading the full profile JSON.
    // Only re-fetch full data/settings when another device bumped revision.
    let current = await resolveCurrentProfileForWrite(user, space);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (!isCurrentScope(user.id, space, requestAuthVersion)) throw new Error("Account or workspace changed while syncing");
      const nextData = patch.data ? mergePlannerData(current.data, normalizeData(patch.data)) : current.data;
      const nextSettings = patch.settings ? mergeSettings(mergeExtensionSettings(current.settings, patch.settings)) : current.settings;
      let rpcResult: any = null;
      const isMissingRpc = (err: any) => err && (
        err.code === "PGRST202"
        || Number(err.status ?? err.statusCode) === 404
        || /Could not find the function/i.test(err.message || "")
      );
      if (unifiedWorkspaceAckRpcSupported) {
        rpcResult = await retryTransientRequest(() => supabase.rpc("save_navopath_workspace_ack", {
          target_workspace_id: space || null,
          expected_revision: current.revision,
          next_data: nextData,
          next_settings: nextSettings,
        }), { retryNetworkFailures: true });
        if (isMissingRpc(rpcResult?.error)) {
          unifiedWorkspaceAckRpcSupported = false;
          rpcResult = null;
        }
      }
      if (!rpcResult && space) {
        rpcResult = await retryTransientRequest(() => supabase.from("navopath_workspaces")
          .update({ data: nextData, settings: nextSettings })
          .eq("id", space).eq("user_id", user.id).eq("revision", current.revision)
          .select("revision"), { retryNetworkFailures: true });
        if (!rpcResult.error && !rpcResult.data?.length) rpcResult.error = { message: "PROFILE_REVISION_CONFLICT" };
      } else if (!rpcResult && ackSaveRpcSupported) {
        rpcResult = await retryTransientRequest(() => supabase.rpc("save_dayflow_profile_ack", {
          expected_revision: current.revision,
          next_data: nextData,
          next_settings: nextSettings,
        }), { retryNetworkFailures: true });
        if (isMissingRpc(rpcResult?.error)) {
          ackSaveRpcSupported = false;
          rpcResult = null;
        }
      }
      if (!space && !rpcResult) {
        rpcResult = await retryTransientRequest(() => supabase.rpc("save_dayflow_profile", {
          expected_revision: current.revision,
          next_data: nextData,
          next_settings: nextSettings,
        }), { retryNetworkFailures: true });
      }
      const { data: rows, error } = rpcResult;
      if (!error && rows?.[0]) {
        if (!isCurrentScope(user.id, space, requestAuthVersion)) throw new Error("Account or workspace changed while syncing");
        const saved: ScopedProfile = {
          userId: user.id,
          data: rows[0].data ? normalizeData(rows[0].data) : nextData,
          settings: rows[0].settings ? mergeSettings(rows[0].settings) : nextSettings,
          revision: Number(rows[0].revision),
        };
        profileCache.set(key, saved);
        return saved;
      }
      if (!/PROFILE_REVISION_CONFLICT|40001/i.test(error?.message || "") || attempt === 2) throw new Error(error?.message || "Sync failed");
      profileCache.delete(key);
      current = await ensureProfile(user, true, space);
    }
    throw new Error("Sync failed");
  }

  async function startSignup(email: string, password: string) {
    return nativeEmail ? (await getNativeSignup()).signup(email, password) : supabase.auth.signUp({
      email, password, options: { emailRedirectTo: emailConfirmationRedirectUrl() },
    });
  }

  async function importPristineDeviceWorkspace(user: User, device?: PlannerData | null) {
    if (!device || selectedSpace(user.id)) return false;
    const requestAuthVersion = authVersion;
    const profile = await ensureProfile(user, true);
    const nextData = (await import("./desktopCloudSignup")).prepareInitialDeviceUpload(profile.data, profile.revision, device);
    if (!nextData || !isCurrentAuth(user.id, requestAuthVersion)) return false;
    // No merge/retry through the ordinary writer here. Another device may have
    // saved since our read, in which case the CAS must refuse the upload.
    const { data, error } = await supabase.rpc("save_dayflow_profile_ack", {
      expected_revision: 0,
      next_data: nextData,
      next_settings: profile.settings,
    });
    if (error || !data?.[0] || !isCurrentAuth(user.id, requestAuthVersion)) return false;
    profileCache.set(scopeKey(user.id, ""), { ...profile, data: nextData, revision: Number(data[0].revision) });
    return true;
  }

  const spaces = async () => (await import("./cloudWorkspaces")).workspaceActions({
    supabase, requireUser, ensureProfile, emptyCloudData, current: () => cachedUser?.id, version: () => authVersion, isCurrentAuth, retryTransientRequest,
  });
  const credentials = async () => (await import("./cloudCredentials")).cloudCredentials(supabase, requireUser, retryTransientRequest, sha256);
  const api: CloudAuthenticationApi = {
    listWorkspaces: async () => (await spaces()).listWorkspaces(),
    createWorkspace: async (...args) => (await spaces()).createWorkspace(...args),
    editWorkspace: async info => (await spaces()).editWorkspace(info),
    deleteWorkspace: async (id, expectedOwner) => (await spaces()).deleteWorkspace(id, expectedOwner),
    selectWorkspace: async (...args) => (await spaces()).selectWorkspace(...args),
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
      const requestAuthVersion = authVersion;
      const space = selectedSpace(user.id);
      const key = scopeKey(user.id, space);
      const cached = options?.cachedProfile;
      const cachedRev = cached?.userId === user.id ? Number(cached.revision || 0) : 0;
      if (cached && cachedRev > 0) {
        if (!profileCache.has(key)) {
          profileCache.set(key, { userId: user.id, data: cached.data, settings: cached.settings, revision: cachedRev });
        }
        if (options?.force) {
          try {
            const { data: revRow, error: revError } = await retryTransientRequest(
              () => profileQuery(user.id, "revision", space).maybeSingle(),
              { retryNetworkFailures: true },
            );
            if (!revError && revRow && Number(revRow.revision || 0) === cachedRev && isCurrentScope(user.id, space, requestAuthVersion)) {
              return { auth, data: cached.data, settings: cached.settings, revision: cachedRev };
            }
          } catch {
            // Fall through to full profile load.
          }
        }
      }
      const profile = await ensureProfile(user, Boolean(options?.force), space);
      return { auth, data: profile.data, settings: profile.settings, revision: profile.revision };
    },

    getKnownRemoteRevision: () => {
      if (!cachedUser?.id) return undefined;
      return profileCache.get(scopeKey(cachedUser.id, selectedSpace(cachedUser.id)))?.revision;
    },

    getRemoteRevision: async () => {
      const user = await requireUser();
      const { data: row, error } = await retryTransientRequest(() => profileQuery(user.id, "revision")
        .maybeSingle(), { retryNetworkFailures: true });
      if (error) throw new Error(error.message);
      const revision = Number(row?.revision || 0);
      return Number.isFinite(revision) && revision >= 0 ? revision : undefined;
    },

    signUp: async (email, password) => {
      const { data, error } = await startSignup(email, password);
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
      if (data.session) await mirrorActiveSession(data.session, true);
      return { user: publicUser(data.user) };
    },

    submitPassword: async (email, password) => {
      const { submitPasswordAuth } = await import("./unifiedPasswordAuth");
      const outcome = await submitPasswordAuth(
        () => supabase.auth.signInWithPassword({ email, password }),
        () => startSignup(email, password),
      );
      if (outcome.kind === "confirmation") return { needsEmailCheck: true };
      const { data, error } = outcome.result;
      if (error) throw Object.assign(new Error(error.code === "signup_disabled" ? error.code : authErrorMessage(error.message)), { status: error.status });
      if (outcome.kind === "signup" && !data.session) return { needsEmailCheck: true };
      if (!data.user || !data.session) throw new Error("Missing session after authentication");
      if (nativeEmail) await (await getNativeSignup()).clear();
      offlineRecoveryAllowed = true;
      setCachedUser(data.user);
      await mirrorActiveSession(data.session, true);
      return { needsEmailCheck: false, accountId: data.user.id };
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
      const fallback = emailConfirmationRedirectUrl();
      const { error } = nativeEmail
        ? await (await getNativeSignup()).resend(email, fallback)
        : await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: fallback } });
      if (error) throw new Error(authErrorMessage(error.message));
      return { message: "确认邮件已重新发送。" };
    },

    completeDesktopEmailConfirmation: nativeEmail ? async (code, device) => (
      (await getNativeSignup()).confirm(code, device)
    ) : undefined,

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
        let confirmedSession: import("@supabase/supabase-js").Session | null = null;
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const { data, error } = await supabase.auth.getSession();
          if (error) throw new Error(authErrorMessage(error.message));
          confirmedSession = data.session ?? null;
          sessionUser = confirmedSession?.user ?? null;
          if (sessionUser) break;
          await new Promise((resolve) => window.setTimeout(resolve, 250));
        }

        setCachedUser(sessionUser);
        if (confirmedSession) await mirrorActiveSession(confirmedSession, true);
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
      if (nativeEmail) await (await getNativeSignup()).clear();
      offlineRecoveryAllowed = false;
      try {
        await supabase.auth.stopAutoRefresh();
      } catch {
        // Session removal below is the authoritative local sign-out step.
      }
      await authSessionStorage.removeItem(authStorageKey);
      await authSessionStorage.removeItem(`${authStorageKey}-code-verifier`);
      resetOAuthClient();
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
      resetOAuthClient();
      setCachedUser(null);
      await supabase.auth.signOut({ scope: "local" });
    },

    sendPasswordResetEmail: async (email) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: cloudEmailCallback(pageUrl, upstreamOrigin, desktop, "recovery"),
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

    applyActions: async actions => (await import("./cloudAiActions")).applyCloudActions(api, actions),
    resetSeed: async () => {
      const reset = (await import("./localPreviewSeed")).fallbackData();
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
        const space = selectedSpace(user.id);
        const key = scopeKey(user.id, space);
        const version = authVersion;
        let latestRevision = profileCache.get(key)?.revision ?? 0;
        const emitIfNewer = (row: any) => {
          if (disposed || !isCurrentScope(user.id, space, version) || !row?.data || !row?.settings) return;
          const nextRevision = Number(row.revision || 0);
          const cachedRevision = profileCache.get(key)?.revision ?? 0;
          const knownRevision = Math.max(latestRevision, cachedRevision);
          latestRevision = knownRevision;
          if (nextRevision <= knownRevision) return;
          const next = { userId: user.id, data: normalizeData(row.data), settings: mergeSettings(row.settings), revision: nextRevision };
          latestRevision = nextRevision;
          profileCache.set(key, next);
          listener({ data: next.data, settings: next.settings, revision: next.revision });
        };
        const reconcileAfterConnect = async () => {
          const { data: row, error } = await retryTransientRequest(() => profileQuery(user.id, "data, settings, revision", space)
            .maybeSingle(), { retryNetworkFailures: true });
          if (!disposed && !error && isCurrentScope(user.id, space, version)) emitIfNewer(row);
        };
        channel = supabase.channel(`dayflow-profile-${user.id}-${space || "default"}`)
          .on("postgres_changes", { event: "UPDATE", schema: "public", table: space ? "navopath_workspaces" : PROFILE_TABLE, filter: space ? `id=eq.${space}` : `user_id=eq.${user.id}` }, (payload) => {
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
    chatGptMcp: canManageChatGptMcpInApp(configuredChatGptMcp(), pageUrl, upstreamOrigin, desktop)
      ? createChatGptMcpActions(pageUrl, async () => {
        const accountVersion = authVersion;
        const { data, error } = await supabase.auth.getSession();
        const session = data.session;
        if (error || !session) return null;
        return { accessToken: session.access_token, isCurrent: () => authVersion === accountVersion && cachedUser?.id === session.user.id };
      }, nativeFetch)
      : undefined,
    reviewTaskSplit: !gateway.connectOrigin ? undefined : async (owner, request) => {
      const version = authVersion;
      return (await import("./connectionsApi")).reviewTaskSplit(supabase, owner, request, gateway.connectOrigin,
        space => isCurrentScope(owner, space, version));
    },
    listMcpTokens: async () => (await credentials()).listMcpTokens(),
    createMcpToken: async (name, options) => (await credentials()).createMcpToken(name, options),
    revokeMcpToken: async (id) => (await credentials()).revokeMcpToken(id),
    createSuperProductivityPairingCode: async () => {
      const user = await requireUser();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const code = gateway.connectOrigin ? "nvp_sp_v2_" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("") : btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
      const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
      const codeHash = await sha256(code);
      const { error } = await retryTransientRequest(() => supabase.from("navopath_sp_pairing_codes").insert({
        code_hash: codeHash, user_id: user.id, expires_at: expiresAt,
      }));
      if (error) throw new Error(error.message);
      return { code, expiresAt };
    },
    requestConnection: upstreamOrigin !== publishedDesktopCloud.origin ? undefined : async (payload) => {
      const user = await requireUser();
      return (await import("./connectionsApi")).requestConnection(payload, user.id, supabase, upstreamOrigin);
    },
    requestSuperProductivitySync: async (path, method = "GET", body) => {
      await requireUser();
      return (await import("./connectionsApi")).requestSuperProductivitySync(path, method, body, supabase, gateway.mcpEndpoint);
    },
    listSyncBridgeStatuses: async () => (await import("./syncBridgeStatusApi")).listSyncBridgeStatuses(supabase, await requireUser()),
    getCalDavCredential: async () => (await credentials()).getCalDavCredential(),
    createCalDavCredential: async () => (await credentials()).createCalDavCredential(),
    revokeCalDavCredential: async () => (await credentials()).revokeCalDavCredential(),
    listCalendarFeedTokens: async () => (await credentials()).listCalendarFeedTokens(),
    getCalendarHistoryToken: async () => {
      const user = await requireUser();
      return (await import("./connectionsApi")).getCalendarHistoryToken(user.id, supabase, gateway.calendarEndpoint);
    },
    createCalendarFeedToken: async () => (await credentials()).createCalendarFeedToken(),
    revokeCalendarFeedToken: async (id) => (await credentials()).revokeCalendarFeedToken(id),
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

    addAccount: (e, p) => getMultiAccountPool().then((m) => m.addAccount(e, p)),
    switchAccount: (id) => getMultiAccountPool().then((m) => m.switchAccount(id)),
    signOutAccount: (id) => getMultiAccountPool().then((m) => m.signOutAccount(id)),

    selectBackgroundImage: async () => ({ path: "" }),
  };

  return api;
}
