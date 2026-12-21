import type { AuthStorage } from "./authSessionStorage";
import { mergePlannerData } from "./syncMerge";
import type { PlannerData } from "./types";

export const DESKTOP_EMAIL_CONFIRMATION_URL = "navopath://auth/confirm";
const PENDING_TTL = 24 * 60 * 60_000;
type SignupAttempt = { userId: string; email: string; startedAt: number; allowDeviceUpload: boolean };

export function createDesktopSignupStorage(storage: AuthStorage, authKey: string) {
  const storageKey = authKey.replace(/-auth-token$/, "-desktop-confirm-auth-token");
  const attemptKey = authKey.replace(/-auth-token$/, "-desktop-pending-auth-token");
  // Keep temporary SDK sessions in memory. Only the PKCE verifier and attempt
  // metadata survive a desktop restart, separate from the normal user session.
  const session = new Map<string, string>();
  const persistent = (key: string) => key.startsWith(storageKey + "-") && key.endsWith("-code-verifier");
  const storeEncrypted = async (key: string, value: string) => {
    const written: unknown = await storage.setItem(key, value);
    if (written === false) throw new Error("Encrypted desktop confirmation storage is unavailable.");
  };
  const isolated: AuthStorage = {
    getItem: (key) => persistent(key) ? storage.getItem(key) : session.get(key) ?? null,
    setItem: (key, value) => persistent(key) ? storeEncrypted(key, value) : void session.set(key, value),
    removeItem: (key) => persistent(key) ? storage.removeItem(key) : void session.delete(key),
  };
  return {
    storageKey,
    isolated,
    forgetSession: () => session.clear(),
    clearAttempt: () => storage.removeItem(attemptKey),
    async setAttempt(userId: string, email: string, allowDeviceUpload = false) {
      await storeEncrypted(attemptKey, JSON.stringify({ userId, email: email.trim().toLowerCase(), startedAt: Date.now(), allowDeviceUpload }));
    },
    async getAttempt(): Promise<SignupAttempt | null> {
      try {
        const raw = await storage.getItem(attemptKey);
        const attempt = raw ? JSON.parse(raw) as Partial<SignupAttempt> : null;
        if (typeof attempt?.userId !== "string" || !attempt.userId || typeof attempt.email !== "string"
          || typeof attempt.startedAt !== "number" || !Number.isFinite(attempt.startedAt)) return null;
        const age = Date.now() - attempt.startedAt;
        if (age < 0 || age > PENDING_TTL) return null;
        return { userId: attempt.userId, email: attempt.email, startedAt: attempt.startedAt, allowDeviceUpload: attempt.allowDeviceUpload === true };
      } catch { return null; }
    },
  };
}

export function hasPlannerContent(data: PlannerData) {
  return [data.goals, data.projects, data.tasks, data.habits, data.habitDailyStates, data.timeEntries,
    data.longTasks, data.events, data.notes, data.drafts, data.scheduleTemplates, data.projectProgressBlocks]
    .some((list) => Array.isArray(list) && list.length > 0);
}

export function prepareInitialDeviceUpload(cloud: PlannerData, revision: number, device?: PlannerData | null) {
  if (revision !== 0 || cloud.importedSeedVersion !== "cloud-empty-v1" || !device || !hasPlannerContent(device)) return null;
  const cloudHasOtherData = Boolean(cloud.savedAt || cloud.aiProfile || cloud.activeAiConversationId)
    || [cloud.chat, cloud.aiConversations, cloud.aiMemories].some(list => list?.length)
    || [cloud.taskLayouts, cloud.pluginConfigs, cloud.sync?.deleted].some(record => Object.keys(record ?? {}).length);
  if (hasPlannerContent(cloud) || cloudHasOtherData) return null;
  const { sync: _tombstones, pluginConfigs: _plugins, aiProfile: _aiProfile,
    activeAiConversationId: _active, ...plans } = device;
  return mergePlannerData(cloud, { ...plans, chat: [], aiConversations: [], aiMemories: [] });
}

type Client = import("@supabase/supabase-js").SupabaseClient;
type User = import("@supabase/supabase-js").User;

export function createDesktopSignupController(opts: {
  accountStorage: AuthStorage;
  authKey: string;
  primary: Client;
  createTemporaryClient: (storageKey: string, storage: AuthStorage) => Client;
  onSession: (user: User) => void;
  seed: (user: User, data?: PlannerData | null) => Promise<boolean>;
}) {
  const { primary } = opts;
  const state = createDesktopSignupStorage(opts.accountStorage, opts.authKey);
  const client = opts.createTemporaryClient(state.storageKey, state.isolated);
  return {
    clear: async () => { await state.clearAttempt(); state.forgetSession(); },
    async signup(email: string, password: string) {
      const active = window.plannerApi;
      const startedLocally = !active?.offlineWorkspaceAccount && (await active?.getAuthState?.())?.mode === "local";
      await state.clearAttempt();
      const result = await client.auth.signUp({
        email, password, options: { emailRedirectTo: DESKTOP_EMAIL_CONFIRMATION_URL },
      });
      if (result.data.user?.identities?.length && !result.data.session && !result.error) {
        await state.setAttempt(result.data.user.id, email, startedLocally);
      }
      if (result.data.session && !result.error) {
        const { error } = await primary.auth.setSession(result.data.session);
        state.forgetSession();
        if (error) return { data: { user: null, session: null }, error };
      }
      return result;
    },
    async resend(email: string, fallback: string) {
      const native = (await state.getAttempt())?.email === email.trim().toLowerCase();
      return (native ? client : primary).auth.resend({
        type: "signup", email, options: { emailRedirectTo: native ? DESKTOP_EMAIL_CONFIRMATION_URL : fallback },
      });
    },
    async confirm(code: string, device?: PlannerData | null) {
      const attempt = await state.getAttempt();
      const check = await primary.auth.getSession();
      if (!attempt || check.error || check.data.session) {
        throw new Error("Desktop confirmation requires the original signed-out registration.");
      }
      try {
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        if (error || !data.session || data.user.id !== attempt.userId
          || data.user.email?.trim().toLowerCase() !== attempt.email) {
          throw new Error("This confirmation could not be matched to the registration on this device.");
        }
        const latest = await state.getAttempt();
        const after = await primary.auth.getSession();
        if (latest?.userId !== attempt.userId || latest.startedAt !== attempt.startedAt || after.error || after.data.session) {
          throw new Error("The desktop account changed while confirming email.");
        }
        await state.clearAttempt();
        const installed = await primary.auth.setSession(data.session);
        if (installed.error || installed.data.user?.id !== attempt.userId) throw new Error("The desktop session could not be opened.");
        opts.onSession(installed.data.user);
        const importedLocal = attempt.allowDeviceUpload && await opts.seed(installed.data.user, device).catch(() => false);
        return { accountId: installed.data.user.id, importedLocal };
      } finally {
        state.forgetSession();
      }
    },
  };
}
