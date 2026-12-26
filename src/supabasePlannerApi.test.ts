import { beforeEach, describe, expect, it, vi } from "vitest";

const createClientMock = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function profileRow(userId: string, title: string, revision = 1) {
  return {
    revision,
    data: {
      version: 1,
      importedSeedVersion: "test",
      generatedAt: "2026-07-19T00:00:00.000Z",
      goals: [],
      projects: [],
      tasks: [{
        id: `task_${userId}`,
        title,
        dueDate: "2026-07-19",
        category: "personal" as const,
        priority: "medium" as const,
        notes: "",
        goalId: "goal_test",
        completed: false,
        createdAt: "2026-07-19T00:00:00.000Z",
        updatedAt: "2026-07-19T00:00:00.000Z",
      }],
      timeEntries: [],
      longTasks: [],
      events: [],
      notes: [],
      drafts: [],
      chat: [],
      aiConversations: [],
      aiMemories: [],
      taskLayouts: {},
    },
    settings: { language: "en" },
  };
}

beforeEach(() => {
  createClientMock.mockReset();
  const localValues = new Map<string, string>();
  const sessionValues = new Map<string, string>();
  const storage = (values: Map<string, string>) => ({
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  });
  vi.stubGlobal("window", {
    desktopApi: undefined,
    localStorage: storage(localValues),
    sessionStorage: storage(sessionValues),
    location: { origin: "https://navopath.test", href: "https://navopath.test/app" },
    history: { replaceState: vi.fn() },
    setTimeout,
    clearTimeout,
  });
});

describe("createSupabasePlannerApi", () => {
  describe("password recovery", () => {
    const user = { id: "recovery-user", email: "user@example.invalid" };

    async function createApi(href: string, currentUser = user) {
      window.location.href = href;
      const auth = {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user: currentUser } }, error: null }),
        onAuthStateChange: vi.fn(),
        resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
        updateUser: vi.fn().mockResolvedValue({ error: null }),
        signOut: vi.fn().mockResolvedValue({ error: null }),
        verifyOtp: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
      };
      createClientMock.mockReturnValue({ auth });
      const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
      return { auth, api: createSupabasePlannerApi("https://supabase.test", "anon") };
    }

    it("sends packaged desktop recovery emails to the HTTPS app", async () => {
      const { api, auth } = await createApi("file:///C:/NavoPath/dist/index.html");
      await api.sendPasswordResetEmail?.(user.email);
      expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(user.email, {
        redirectTo: "https://navopath.com/app?auth_callback=recovery",
      });
    });

    it.each([
      "https://navopath.test/app",
      "https://navopath.test/app?auth_callback=recovery",
      "https://navopath.test/app?auth_callback=recovery#error=access_denied&error_code=otp_expired",
      "https://navopath.test/app?auth_callback=recovery#type=signup&access_token=stub&refresh_token=stub",
    ])("requires a verified recovery link even when a user is signed in (%s)", async (href) => {
      const { api, auth } = await createApi(href, { id: "regular-user", email: "regular@example.invalid" });
      expect(await api.completePasswordRecovery?.()).toBe(false);
      expect(await api.resetPassword?.("NewPassword1")).toBe(false);
      expect(auth.updateUser).not.toHaveBeenCalled();
    });

    it("isolates a recovery session, clears callback credentials, and signs out after updating", async () => {
      const { api, auth } = await createApi("https://navopath.test/app?auth_callback=recovery&token_hash=stub&type=recovery");
      expect(createClientMock.mock.calls[0][2].auth).toMatchObject({
        storageKey: "sb-supabase-auth-token-recovery",
        persistSession: false,
        autoRefreshToken: false,
      });
      expect(await api.completePasswordRecovery?.()).toBe(true);
      expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "stub", type: "recovery" });
      expect(window.history.replaceState).toHaveBeenCalledWith(null, "", "/app?auth_callback=recovery");
      expect(await api.resetPassword?.("NewPassword1")).toBe(true);
      expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: "NewPassword1" });
      expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
      expect(await api.resetPassword?.("AnotherPassword1")).toBe(false);
    });
  });

  it("preserves newer cloud profile details when another setting changes", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const stale = profileRow(user.id, "Cloud", 1);
    const current = { ...profileRow(user.id, "Cloud", 2), settings: { language: "en", displayName: "New name", avatarDataUrl: "data:image/png;base64,AAAA" } };
    const maybeSingle = vi.fn()
      .mockResolvedValueOnce({ data: stale, error: null })
      .mockResolvedValueOnce({ data: { revision: 2 }, error: null })
      .mockResolvedValueOnce({ data: current, error: null });
    const rpc = vi.fn(async (_name, args) => ({ data: [{ revision: 3 }], error: null }));
    createClientMock.mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }), onAuthStateChange: vi.fn() },
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) })) })),
      rpc,
    });
    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await api.getBootstrap?.();
    const saved = await api.saveSettings({ theme: "dark" });
    expect(maybeSingle).toHaveBeenCalledTimes(3);
    expect(saved).toMatchObject({ theme: "dark", displayName: "New name", avatarDataUrl: current.settings.avatarDataUrl });
    expect(rpc.mock.calls[0][1].expected_revision).toBe(2);
  });

  it("skips downloading full profile JSON when cached revision matches and uses ack RPC", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const initial = profileRow(user.id, "Cloud", 4);
    const maybeSingle = vi.fn()
      .mockResolvedValueOnce({ data: initial, error: null })
      .mockResolvedValueOnce({ data: { revision: 4 }, error: null });
    const select = vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) }));
    const rpc = vi.fn(async () => ({ data: [{ revision: 5 }], error: null }));
    createClientMock.mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }), onAuthStateChange: vi.fn() },
      from: vi.fn(() => ({ select })),
      rpc,
    });
    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await api.getBootstrap?.();
    const saved = await api.saveSettings({ theme: "dark" });
    expect(select).toHaveBeenNthCalledWith(1, "data, settings, revision");
    expect(select).toHaveBeenNthCalledWith(2, "revision");
    expect(maybeSingle).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith("save_navopath_workspace_ack", expect.objectContaining({ target_workspace_id: null, expected_revision: 4 }));
    expect(saved.theme).toBe("dark");
    expect(api.getKnownRemoteRevision?.()).toBe(5);
  });

  it("falls back to save_dayflow_profile when unified and ack RPCs are unavailable", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const initial = profileRow(user.id, "Cloud", 2);
    const maybeSingle = vi.fn()
      .mockResolvedValueOnce({ data: initial, error: null })
      .mockResolvedValueOnce({ data: { revision: 2 }, error: null });
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Could not find the function public.save_navopath_workspace_ack" } })
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Could not find the function public.save_dayflow_profile_ack" } })
      .mockImplementationOnce(async (_name, args) => ({ data: [{ data: args.next_data, settings: args.next_settings, revision: 3 }], error: null }));
    createClientMock.mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }), onAuthStateChange: vi.fn() },
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) })) })),
      rpc,
    });
    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await api.getBootstrap?.();
    const saved = await api.saveSettings({ theme: "dark" });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["save_navopath_workspace_ack", "save_dayflow_profile_ack", "save_dayflow_profile"]);
    expect(saved.theme).toBe("dark");
    expect(api.getKnownRemoteRevision?.()).toBe(3);
  });

  it("allows knownStateRevision query parameter in requestSuperProductivitySync", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ pairId: "pair-1", stateRevision: 7, unchanged: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    createClientMock.mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user, access_token: "tok" } }, error: null }), onAuthStateChange: vi.fn() },
    });
    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    const result = await api.requestSuperProductivitySync?.("/state?knownStateRevision=7");
    expect(result).toEqual({ pairId: "pair-1", stateRevision: 7, unchanged: true });
    await expect(api.requestSuperProductivitySync?.("/state?bad=1")).rejects.toThrow("Invalid synchronization endpoint");
  });

  it("reapplies only the edited fields after a settings revision conflict", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const current = { ...profileRow(user.id, "Cloud", 2), settings: { language: "en", displayName: "Other device", avatarDataUrl: "data:image/png;base64,AAAA" } };
    const maybeSingle = vi.fn()
      .mockResolvedValueOnce({ data: profileRow(user.id, "Cloud", 1), error: null })
      .mockResolvedValueOnce({ data: current, error: null });
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: "PROFILE_REVISION_CONFLICT" } })
      .mockImplementationOnce(async (_name, args) => ({ data: [{ data: args.next_data, settings: args.next_settings, revision: 3 }], error: null }));
    createClientMock.mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }), onAuthStateChange: vi.fn() },
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) })) })),
      rpc,
    });
    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    const saved = await api.saveSettings({ language: "zh" });
    expect(saved).toMatchObject({ language: "zh", displayName: "Other device", avatarDataUrl: current.settings.avatarDataUrl });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("refreshes the auth session once after a JWT 401 and retries the profile request", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const maybeSingle = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: "Invalid JWT", status: 401 } })
      .mockResolvedValueOnce({ data: { revision: 12 }, error: null });
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const auth = {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
      onAuthStateChange: vi.fn(),
    };
    createClientMock.mockReturnValue({ auth, from: vi.fn(() => ({ select })) });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await expect(api.getRemoteRevision?.()).resolves.toBe(12);
    expect(auth.refreshSession).toHaveBeenCalledOnce();
    expect(maybeSingle).toHaveBeenCalledTimes(2);
  });

  it("checks the cloud revision without downloading the workspace", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const maybeSingle = vi.fn().mockResolvedValue({ data: { revision: 12 }, error: null });
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      from,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await expect(api.getRemoteRevision?.()).resolves.toBe(12);
    expect(select).toHaveBeenCalledWith("revision");
    expect(eq).toHaveBeenCalledWith("user_id", user.id);
  });

  it("skips full profile download in getBootstrap when cached revision matches", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const cachedData = { tasks: [], projects: [], events: [] } as any;
    const cachedSettings = { language: "zh" } as any;
    const remoteFull = { data: { tasks: [{ id: "t2" }], projects: [], events: [] }, settings: { language: "en" }, revision: 8 };
    const maybeSingle = vi.fn()
      .mockResolvedValueOnce({ data: { revision: 7 }, error: null })
      .mockResolvedValueOnce({ data: { revision: 8 }, error: null })
      .mockResolvedValueOnce({ data: remoteFull, error: null });
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      from,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    const first = await api.getBootstrap?.({ force: true, cachedProfile: { userId: user.id, data: cachedData, settings: cachedSettings, revision: 7 } });
    expect(first?.revision).toBe(7);
    expect(first?.data).toBe(cachedData);
    expect(select).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenNthCalledWith(1, "revision");

    const second = await api.getBootstrap?.({ force: true, cachedProfile: { userId: user.id, data: cachedData, settings: cachedSettings, revision: 7 } });
    expect(second?.revision).toBe(8);
    expect(select).toHaveBeenNthCalledWith(2, "revision");
    expect(select).toHaveBeenNthCalledWith(3, "data, settings, revision");
  });

  it("routes production Supabase fetches through the NavoPath origin", async () => {
    window.location = { origin: "https://navopath.com", href: "https://navopath.com/app" } as any;
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn(),
      },
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    createSupabasePlannerApi("https://project.supabase.co", "anon");
    const options = createClientMock.mock.calls[0][2];
    await options.global.fetch("https://project.supabase.co/rest/v1/dayflow_profiles?select=revision");
    await options.global.fetch("https://project.supabase.co/auth/v1/token?grant_type=refresh_token");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0];
    expect(String(requestUrl)).toBe("https://navopath.com/api/supabase/rest/v1/dayflow_profiles?select=revision");
    expect(requestInit).toBeUndefined();
    expect(String(fetchMock.mock.calls[1][0])).toBe("https://navopath.com/api/supabase/auth/v1/token?grant_type=refresh_token");
    expect(fetchMock.mock.calls[1][1].signal).toBeInstanceOf(AbortSignal);
    vi.unstubAllGlobals();
  });

  it("uses the direct Supabase Auth client for consent while sharing the browser session", async () => {
    window.location = { origin: "https://navopath.com", href: "https://navopath.com/oauth/consent" } as any;
    const authDetails = { authorization_id: "authorization_test", client: { name: "Inspector" }, scope: "openid", redirect_uri: "http://localhost/callback" };
    const getAuthorizationDetails = vi.fn().mockResolvedValue({ data: authDetails, error: null });
    const approveAuthorization = vi.fn().mockResolvedValue({ data: { redirect_url: "http://localhost/callback?code=redacted" }, error: null });
    const denyAuthorization = vi.fn().mockResolvedValue({ data: { redirect_url: "http://localhost/callback?error=access_denied" }, error: null });
    const plannerClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn(),
      },
    };
    const oauthClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user_1" } }, error: null }),
        oauth: { getAuthorizationDetails, approveAuthorization, denyAuthorization },
      },
    };
    createClientMock.mockReturnValueOnce(plannerClient).mockReturnValueOnce(oauthClient);

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://qplymrkgsnaaamxggwxw.supabase.co", "publishable");

    await expect(api.getOAuthAuthorizationDetails?.("authorization_test")).resolves.toEqual({ data: authDetails, error: null });
    await expect(api.approveOAuthAuthorization?.("authorization_test")).resolves.toEqual({ data: { redirect_url: "http://localhost/callback?code=redacted" }, error: null });
    await expect(api.denyOAuthAuthorization?.("authorization_test")).resolves.toEqual({ data: { redirect_url: "http://localhost/callback?error=access_denied" }, error: null });
    expect(oauthClient.auth.getUser).toHaveBeenCalledTimes(3);
    expect(getAuthorizationDetails).toHaveBeenCalledWith("authorization_test");
    expect(approveAuthorization).toHaveBeenCalledWith("authorization_test");
    expect(denyAuthorization).toHaveBeenCalledWith("authorization_test");

    const plannerOptions = createClientMock.mock.calls[0][2];
    const oauthOptions = createClientMock.mock.calls[1][2];
    expect(oauthOptions.auth.storageKey).toBe(plannerOptions.auth.storageKey);
    expect(oauthOptions.auth.storage).toBe(plannerOptions.auth.storage);
    expect(oauthOptions.global).toBeUndefined();
  });

  it("retries MCP token generation when the schema cache is temporarily unavailable", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: "Could not query the database for the schema cache. Retrying." } })
      .mockResolvedValueOnce({
        data: [{
          id: "token_1",
          name: "My agent",
          token_prefix: "nvp_12345678",
          created_at: "2026-09-22T00:00:00.000Z",
          last_used_at: null,
        }],
        error: null,
      });
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      rpc,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await expect(api.createMcpToken?.("My agent")).resolves.toEqual({
      token: expect.stringMatching(/^nvp_[0-9a-f]{64}$/),
      metadata: {
        id: "token_1",
        name: "My agent",
        tokenPrefix: "nvp_12345678",
        scopeMode: "all",
        workspaceId: undefined,
        workspaceTitle: undefined,
        createdAt: "2026-09-22T00:00:00.000Z",
        lastUsedAt: undefined,
      },
    });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenNthCalledWith(1, "create_mcp_token", expect.objectContaining({ token_name: "My agent" }));
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  });

  it("refreshes an expired desktop session before generating an MCP token", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: "Invalid JWT", status: 401 } })
      .mockResolvedValueOnce({
        data: [{
          id: "token_1",
          name: "Desktop",
          token_prefix: "nvp_12345678",
          created_at: "2026-09-22T00:00:00.000Z",
          last_used_at: null,
        }],
        error: null,
      });
    const auth = {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
      onAuthStateChange: vi.fn(),
    };
    createClientMock.mockReturnValue({ auth, rpc });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await expect(api.createMcpToken?.("Desktop")).resolves.toMatchObject({
      token: expect.stringMatching(/^nvp_[0-9a-f]{64}$/),
      metadata: { id: "token_1", tokenPrefix: "nvp_12345678" },
    });
    expect(auth.refreshSession).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("avoids a direct Realtime socket on production web", async () => {
    window.location = { origin: "https://navopath.com", href: "https://navopath.com/app" } as any;
    const user = { id: "user_1", email: "user@example.com" };
    const channel = vi.fn();
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      channel,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://project.supabase.co", "anon");
    const unsubscribe = api.subscribeToRemoteChanges?.(vi.fn());
    await Promise.resolve();

    expect(channel).not.toHaveBeenCalled();
    expect(unsubscribe).toBeTypeOf("function");
    unsubscribe?.();
  });

  it("does not treat an email-confirmation signup as an authenticated session", async () => {
    const pendingUser = { id: "user_pending", email: "pending@example.com" };
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn(),
        signUp: vi.fn().mockResolvedValue({ data: { user: pendingUser, session: null }, error: null }),
      },
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await expect(api.signUp?.("pending@example.com", "password")).resolves.toEqual(expect.objectContaining({
      user: pendingUser,
      requiresEmailConfirmation: true,
    }));
    await expect(api.getAuthState?.()).resolves.toEqual({
      mode: "cloud",
      user: null,
      configured: true,
    });
  });

  it("reuses the profile initialized by immediate signup during the first bootstrap", async () => {
    const user = { id: "user_new", email: "new@example.com" };
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const insert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) })),
      insert,
    }));
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn(),
        signUp: vi.fn().mockResolvedValue({ data: { user, session: { user } }, error: null }),
      },
      from,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await api.signUp?.("new@example.com", "password");
    const bootstrap = await api.getBootstrap?.();

    expect(bootstrap?.auth.user).toEqual(user);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("primes only the current account cache and preserves a newer profile", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const maybeSingle = vi.fn().mockResolvedValue({ data: profileRow(user.id, "Cloud", 8), error: null });
    const from = vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) })),
    }));
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      from,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await api.getAuthState?.();

    expect((await api.getBootstrap?.({
      cachedProfile: {
        userId: user.id,
        data: profileRow(user.id, "Cached", 5).data,
        settings: { language: "en" } as any,
        revision: 5,
      },
    }))?.data?.tasks[0]?.title).toBe("Cached");
    expect(maybeSingle).not.toHaveBeenCalled();

    await api.getBootstrap?.({ force: true });

    expect((await api.getBootstrap?.({
      cachedProfile: {
        userId: user.id,
        data: profileRow(user.id, "Stale", 6).data,
        settings: { language: "en" } as any,
        revision: 6,
      },
    }))?.data?.tasks[0]?.title).toBe("Cloud");
    expect((await api.getBootstrap?.({
      cachedProfile: {
        userId: "another_user",
        data: profileRow(user.id, "Other", 9).data,
        settings: { language: "en" } as any,
        revision: 9,
      },
    }))?.data?.tasks[0]?.title).toBe("Cloud");
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });

  it("clears the local session even when the sign-out request fails offline", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const removeItem = vi.fn().mockResolvedValue(undefined);
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
        stopAutoRefresh: vi.fn().mockResolvedValue(undefined),
        signOut: vi.fn().mockResolvedValue({ error: { message: "Offline" } }),
      },
    });
    window.desktopApi = {
      authStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem },
    } as any;

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await expect(api.getAuthState?.()).resolves.toEqual(expect.objectContaining({ user }));

    await expect(api.signOut?.()).resolves.toBeUndefined();
    expect(removeItem).toHaveBeenCalledWith("sb-supabase-auth-token");
    expect(removeItem).toHaveBeenCalledWith("sb-supabase-auth-token-code-verifier");
    await expect(api.getAuthState?.()).resolves.toEqual(expect.objectContaining({ user: null }));
  });

  it("does not let the initial session lookup overwrite a completed sign-in", async () => {
    const initialSession = deferred<{ data: { session: null }; error: null }>();
    const user = { id: "user_new", email: "new@example.com" };
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn(() => initialSession.promise),
        onAuthStateChange: vi.fn(),
        signInWithPassword: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      },
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await api.signIn?.("new@example.com", "password");
    initialSession.resolve({ data: { session: null }, error: null });
    await initialSession.promise;
    await Promise.resolve();

    await expect(api.getAuthState?.()).resolves.toEqual({
      mode: "cloud",
      user,
      configured: true,
    });
  });

  it("does not reuse a late profile response after the authenticated user changes", async () => {
    const userA = { id: "user_a", email: "a@example.com" };
    const userB = { id: "user_b", email: "b@example.com" };
    const oldProfile = deferred<{ data: ReturnType<typeof profileRow>; error: null }>();
    let authHandler: ((_event: string, session: { user: typeof userA } | null) => void) | undefined;
    const maybeSingle = vi.fn((userId: string) => userId === userA.id
      ? oldProfile.promise
      : Promise.resolve({ data: profileRow(userB.id, "User B"), error: null }));
    const from = vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn((_column: string, userId: string) => ({
          maybeSingle: () => maybeSingle(userId),
        })),
      })),
    }));
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user: userA } }, error: null }),
        onAuthStateChange: vi.fn((handler) => {
          authHandler = handler;
        }),
      },
      from,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await api.getAuthState?.();
    const staleLoad = api.getBootstrap?.({ force: true });
    await vi.waitFor(() => expect(maybeSingle).toHaveBeenCalledWith(userA.id));

    authHandler?.("SIGNED_IN", { user: userB });
    await expect(api.getBootstrap?.({ force: true })).resolves.toEqual(expect.objectContaining({
      auth: expect.objectContaining({ user: userB }),
      data: expect.objectContaining({ tasks: [expect.objectContaining({ title: "User B" })] }),
    }));

    oldProfile.resolve({ data: profileRow(userA.id, "User A"), error: null });
    await staleLoad;
    await expect(api.getData()).resolves.toEqual(expect.objectContaining({
      tasks: [expect.objectContaining({ title: "User B" })],
    }));
  });

  it("does not send an old user's pending save after authentication changes", async () => {
    const userA = { id: "user_a", email: "a@example.com" };
    const userB = { id: "user_b", email: "b@example.com" };
    const oldProfile = deferred<{ data: ReturnType<typeof profileRow>; error: null }>();
    let authHandler: ((_event: string, session: { user: typeof userA } | null) => void) | undefined;
    const from = vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({ maybeSingle: () => oldProfile.promise })),
      })),
    }));
    const rpc = vi.fn();
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user: userA } }, error: null }),
        onAuthStateChange: vi.fn((handler) => {
          authHandler = handler;
        }),
      },
      from,
      rpc,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await api.getAuthState?.();
    const save = api.saveData?.(profileRow(userA.id, "Changed").data);
    await vi.waitFor(() => expect(from).toHaveBeenCalled());

    authHandler?.("SIGNED_IN", { user: userB });
    oldProfile.resolve({ data: profileRow(userA.id, "User A"), error: null });

    await expect(save).rejects.toThrow("Account or workspace changed while syncing");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("finishes password authentication before loading the cloud profile", async () => {
    const schemaCacheError = {
      message: "Could not query the database for the schema cache",
    };
    const user = { id: "user_1", email: "user@example.com" };
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: schemaCacheError });
    const insert = vi.fn().mockResolvedValue({ error: schemaCacheError });
    const select = vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) }));
    const from = vi.fn(() => ({ select, insert }));

    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn(),
        signInWithPassword: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      },
      from,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await expect(api.signIn?.("user@example.com", "password")).resolves.toEqual({ user });
    expect(maybeSingle).not.toHaveBeenCalled();

    await expect(api.getBootstrap?.({ force: true })).rejects.toThrow("Cloud profile load failed");
    expect(maybeSingle).toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("never exposes a temporary empty workspace when an existing profile cannot load", async () => {
    const user = { id: "user_existing", email: "existing@example.com" };
    const maybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Cloud request timed out. Please try again." },
    });
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      from: vi.fn(() => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) })),
      })),
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");

    await expect(api.getBootstrap?.({ force: true })).rejects.toThrow("Cloud profile load failed");
    await expect(api.getData()).rejects.toThrow("Cloud profile load failed");
  });

  it("applies newer profile revisions from realtime events and reconnect reconciliation", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const row = (revision: number, title: string) => ({
      revision,
      data: {
        version: 1,
        importedSeedVersion: "test",
        generatedAt: "2026-07-19T00:00:00.000Z",
        goals: [],
        projects: [],
        tasks: [{ id: `task_${revision}`, title, completed: false, createdAt: "2026-07-19T00:00:00.000Z" }],
        timeEntries: [],
        longTasks: [],
        events: [],
        notes: [],
        drafts: [],
        chat: [],
        aiConversations: [],
        aiMemories: [],
        taskLayouts: {},
      },
      settings: { language: "en" },
    });
    let currentRow = row(1, "Initial");
    const maybeSingle = vi.fn(async () => ({ data: currentRow, error: null }));
    const select = vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) }));
    const from = vi.fn(() => ({ select }));
    let changeHandler: ((payload: { new: unknown }) => void) | undefined;
    let statusHandler: ((status: string) => void) | undefined;
    const channelApi = {
      on: vi.fn((_event, _filter, handler) => {
        changeHandler = handler;
        return channelApi;
      }),
      subscribe: vi.fn((handler) => {
        statusHandler = handler;
        return channelApi;
      }),
    };
    const removeChannel = vi.fn();

    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      from,
      channel: vi.fn(() => channelApi),
      removeChannel,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await api.getBootstrap?.({ force: true });
    const listener = vi.fn();
    const unsubscribe = api.subscribeToRemoteChanges?.(listener);
    await vi.waitFor(() => expect(statusHandler).toBeTypeOf("function"));

    currentRow = row(2, "Recovered after reconnect");
    statusHandler?.("SUBSCRIBED");
    await vi.waitFor(() => expect(listener).toHaveBeenCalledWith(expect.objectContaining({ revision: 2 })));

    changeHandler?.({ new: row(3, "Live update") });
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 3 }));
    changeHandler?.({ new: row(2, "Stale update") });
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe?.();
    expect(removeChannel).toHaveBeenCalledWith(channelApi);
  });

  it("merges habits and daily habit states by id when saving from another device", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const remoteHabit = { id: "habit_remote", title: "Remote habit", defaultDurationMinutes: 20, createdAt: "2026-07-19T00:00:00.000Z", updatedAt: "2026-07-19T01:00:00.000Z" };
    const remoteState = { id: "state_remote", habitId: remoteHabit.id, date: "2026-07-19", completed: true, createdAt: "2026-07-19T01:00:00.000Z", updatedAt: "2026-07-19T01:00:00.000Z" };
    const baseData = {
      version: 1, importedSeedVersion: "test", generatedAt: "2026-07-19T00:00:00.000Z",
      goals: [], projects: [], tasks: [], habits: [remoteHabit], habitDailyStates: [remoteState],
      timeEntries: [], longTasks: [], events: [], notes: [], drafts: [], chat: [], aiConversations: [], aiMemories: [], taskLayouts: {},
    };
    const maybeSingle = vi.fn().mockResolvedValue({ data: { revision: 1, data: baseData, settings: { language: "en" } }, error: null });
    const from = vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) })) }));
    const rpc = vi.fn(async (_name, args) => ({
      data: [{ revision: 2, data: args.next_data, settings: args.next_settings }],
      error: null,
    }));
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      from,
      rpc,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    await api.getBootstrap?.({ force: true });
    const localHabit = { id: "habit_local", title: "Local habit", defaultDurationMinutes: 15, createdAt: "2026-07-19T02:00:00.000Z", updatedAt: "2026-07-19T02:00:00.000Z" };
    const saved = await api.saveData?.({ ...baseData, habits: [localHabit], habitDailyStates: [] });

    expect(saved?.habits?.map((habit) => habit.id).sort()).toEqual(["habit_local", "habit_remote"]);
    expect(saved?.habitDailyStates).toEqual([remoteState]);
    expect(api.getKnownRemoteRevision?.()).toBe(2);
  });

  it("retries calendar subscription generation after a transient pool timeout", async () => {
    const user = { id: "user_1", email: "user@example.com" };
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: "Timed out acquiring connection from connection pool." } })
      .mockResolvedValueOnce({ data: [{ id: "token_1", token_prefix: "nvc_12345678", created_at: "2026-07-19T00:00:00.000Z", last_used_at: null }], error: null });
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      rpc,
    });

    const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
    const api = createSupabasePlannerApi("https://supabase.test", "anon");
    const created = await api.createCalendarFeedToken?.();

    expect(created?.metadata.id).toBe("token_1");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("stops retrying when the cloud service never responds", async () => {
    const timeoutSpy = vi.spyOn(window, "setTimeout").mockImplementation((handler: TimerHandler) => {
      if (typeof handler === "function") handler();
      return {} as ReturnType<typeof setTimeout>;
    });
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout").mockImplementation(() => undefined);
    const user = { id: "user_1", email: "user@example.com" };
    const abortSignal = vi.fn(() => new Promise(() => undefined));
    const rpc = vi.fn(() => ({ abortSignal }));
    createClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { user } }, error: null }),
        onAuthStateChange: vi.fn(),
      },
      rpc,
    });

    try {
      const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
      const api = createSupabasePlannerApi("https://supabase.test", "anon");
      const result = api.createCalendarFeedToken?.().catch((error) => error);

      await expect(result).resolves.toEqual(expect.objectContaining({ message: "Cloud request timed out. Please try again." }));
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(abortSignal).toHaveBeenCalledTimes(2);
    } finally {
      timeoutSpy.mockRestore();
      clearTimeoutSpy.mockRestore();
    }
  });

  describe("multi-account sessions", () => {
    it("adds a second account without signing out the active account, switches between them, and reads/writes secondary workspaces", async () => {
      const userA = { id: "11111111-1111-1111-1111-111111111111", email: "a@example.com" };
      const userB = { id: "22222222-2222-2222-2222-222222222222", email: "b@example.com" };
      const sessionA = { access_token: "tok_a", refresh_token: "ref_a", user: userA };
      const sessionB = { access_token: "tok_b", refresh_token: "ref_b", user: userB };
      let currentPrimarySession = sessionA;

      const primaryClient = {
        auth: {
          getSession: vi.fn(async () => ({ data: { session: currentPrimarySession }, error: null })),
          setSession: vi.fn(async ({ access_token }: { access_token: string }) => {
            currentPrimarySession = access_token === "tok_b" ? sessionB : sessionA;
            return { data: { session: currentPrimarySession }, error: null };
          }),
          onAuthStateChange: vi.fn(),
          stopAutoRefresh: vi.fn(),
          signOut: vi.fn().mockResolvedValue({ error: null }),
        },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: profileRow(currentPrimarySession.user.id, "Primary Task", 2), error: null }),
            })),
          })),
        })),
      };

      const isolatedAddClient = {
        auth: {
          signInWithPassword: vi.fn().mockResolvedValue({ data: { user: userB, session: sessionB }, error: null }),
          signUp: vi.fn(),
        },
      };

      const secondaryRowB = profileRow(userB.id, "Secondary Work Task", 5);
      const secondaryClientB = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: sessionB }, error: null }),
          setSession: vi.fn().mockResolvedValue({ data: { session: sessionB }, error: null }),
        },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: secondaryRowB, error: null }),
            })),
          })),
        })),
        rpc: vi.fn().mockResolvedValue({ data: [secondaryRowB], error: null }),
      };

      createClientMock
        .mockReturnValueOnce(primaryClient)
        .mockReturnValueOnce(isolatedAddClient);

      const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
      const { readAccountRegistry } = await import("./accountManager");
      const api = createSupabasePlannerApi("https://supabase.test", "anon");

      expect((await api.getAuthState?.())?.user?.id).toBe(userA.id);

      const added = await api.addAccount?.("b@example.com", "secret");
      expect(added).toEqual({ needsEmailCheck: false, user: userB });
      expect(isolatedAddClient.auth.signUp).not.toHaveBeenCalled();
      expect((await api.getAuthState?.())?.user?.id).toBe(userA.id);
      expect(readAccountRegistry().accounts.map((item) => item.id)).toEqual([userA.id, userB.id]);

      const switched = await api.switchAccount?.(userB.id);
      expect(switched?.user?.id).toBe(userB.id);
      expect((await api.getAuthState?.())?.user?.id).toBe(userB.id);
      expect(readAccountRegistry().activeAccountId).toBe(userB.id);

      const removedBg = await api.signOutAccount?.(userA.id);
      expect(removedBg).toEqual({ switchedToAccountId: undefined });
      expect((await api.getAuthState?.())?.user?.id).toBe(userB.id);
      expect(readAccountRegistry().accounts.map((item) => item.id)).toEqual([userB.id]);
    });

    it("never triggers signUp when addAccount credentials fail", async () => {
      const userA = { id: "11111111-1111-1111-1111-111111111111", email: "a@example.com" };
      const sessionA = { user: userA, access_token: "tok-a", refresh_token: "ref-a" };
      const primaryClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: sessionA }, error: null }),
          onAuthStateChange: vi.fn(),
        },
      };
      const isolatedAddClient = {
        auth: {
          signInWithPassword: vi.fn().mockResolvedValue({ data: { user: null, session: null }, error: { message: "Invalid login credentials", status: 400 } }),
          signUp: vi.fn(),
        },
      };
      createClientMock.mockReturnValueOnce(primaryClient).mockReturnValueOnce(isolatedAddClient);
      const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
      const api = createSupabasePlannerApi("https://supabase.test", "anon");
      await api.getAuthState?.();
      await expect(api.addAccount?.("typo@example.com", "wrong")).rejects.toThrow("邮箱或密码不正确");
      expect(isolatedAddClient.auth.signUp).not.toHaveBeenCalled();
    });

    it("isolates profile cache and Realtime channels by (userId, workspaceId)", async () => {
      const user = { id: "11111111-1111-1111-1111-111111111111", email: "a@example.com" };
      const spaceId = "22222222-2222-4222-8222-222222222222";
      const channelNames: string[] = [];
      const defaultRow = profileRow(user.id, "Default Task", 1);
      const customRow = profileRow(user.id, "Custom Space Task", 3);
      const makeChannel = (name: string) => {
        channelNames.push(name);
        const ch = { on: vi.fn(() => ch), subscribe: vi.fn(() => ch) };
        return ch;
      };
      const supabaseClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: { user, access_token: "tok" } }, error: null }),
          onAuthStateChange: vi.fn(),
        },
        from: vi.fn((table: string) => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => (table === "navopath_workspaces"
              ? { eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: customRow, error: null }) })) }
              : { maybeSingle: vi.fn().mockResolvedValue({ data: defaultRow, error: null }) })),
          })),
        })),
        channel: vi.fn(makeChannel),
        removeChannel: vi.fn(),
      };
      createClientMock.mockReturnValue(supabaseClient);

      const { setSpace } = await import("./workspaceScope");
      const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
      const api = createSupabasePlannerApi("https://supabase.test", "anon");

      setSpace(user.id, "");
      const bootDefault = await api.getBootstrap?.();
      expect(bootDefault?.data?.tasks[0]?.title).toBe("Default Task");
      expect(api.getKnownRemoteRevision?.()).toBe(1);
      const unsubDefault = api.subscribeToRemoteChanges?.(vi.fn());

      setSpace(user.id, spaceId);
      const bootCustom = await api.getBootstrap?.();
      expect(bootCustom?.data?.tasks[0]?.title).toBe("Custom Space Task");
      expect(api.getKnownRemoteRevision?.()).toBe(3);
      const unsubCustom = api.subscribeToRemoteChanges?.(vi.fn());

      // Switching back to default serves its own cached revision immediately
      setSpace(user.id, "");
      expect(api.getKnownRemoteRevision?.()).toBe(1);
      const cachedDefault = await api.getData();
      expect(cachedDefault.tasks[0]?.title).toBe("Default Task");

      await vi.waitFor(() => {
        expect(channelNames).toContain(`dayflow-profile-${user.id}-default`);
        expect(channelNames).toContain(`dayflow-profile-${user.id}-${spaceId}`);
      });
      unsubDefault?.();
      unsubCustom?.();
    });

    it("stops auto-refresh and resets oauthSupabase when switching accounts", async () => {
      const userA = { id: "11111111-1111-1111-1111-111111111111", email: "a@example.com" };
      const userB = { id: "22222222-2222-2222-2222-222222222222", email: "b@example.com" };
      const sessionA = { user: userA, access_token: "tok-a", refresh_token: "ref-a" };
      const sessionB = { user: userB, access_token: "tok-b", refresh_token: "ref-b" };
      window.localStorage.setItem("sb-supabase-acct-" + userB.id + "-auth-token", JSON.stringify(sessionB));

      const primaryClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: sessionA }, error: null }),
          setSession: vi.fn().mockResolvedValue({ data: { session: sessionB }, error: null }),
          onAuthStateChange: vi.fn(),
        },
      };
      const oauthClient1 = {
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: userA }, error: null }),
          stopAutoRefresh: vi.fn().mockResolvedValue(undefined),
          oauth: { getAuthorizationDetails: vi.fn().mockResolvedValue({ data: { authorization_id: "auth-1", client: { name: "MCP" }, scope: "email", redirect_uri: "https://client.test" }, error: null }) },
        },
      };
      const oauthClient2 = {
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: userB }, error: null }),
          stopAutoRefresh: vi.fn().mockResolvedValue(undefined),
          oauth: { getAuthorizationDetails: vi.fn().mockResolvedValue({ data: { authorization_id: "auth-1", client: { name: "MCP" }, scope: "email", redirect_uri: "https://client.test" }, error: null }) },
        },
      };
      createClientMock
        .mockReturnValueOnce(primaryClient)
        .mockReturnValueOnce(oauthClient1)
        .mockReturnValueOnce(oauthClient2);

      const { createSupabasePlannerApi } = await import("./supabasePlannerApi");
      const api = createSupabasePlannerApi("https://supabase.test", "anon");
      await api.getAuthState?.();
      await api.getOAuthAuthorizationDetails?.("auth-1");
      expect(oauthClient1.auth.getUser).toHaveBeenCalledTimes(1);

      await api.switchAccount?.(userB.id);
      expect(oauthClient1.auth.stopAutoRefresh).toHaveBeenCalledTimes(1);

      await api.getOAuthAuthorizationDetails?.("auth-1");
      expect(oauthClient2.auth.getUser).toHaveBeenCalledTimes(1);
    });
  });
});
