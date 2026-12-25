import {
  accountDisplayTitle,
  LOCAL_WORKSPACE_ID,
  readAccountRegistry,
  subscribeAccountRegistry,
  updateStoredAccountMeta,
  upsertStoredAccount,
} from "./accountManager";
import type { CloudAuthenticationApi } from "./browserFallback";
import type { Language, PlannerApi, Settings, StoredAccountSummary } from "./types";
import { ACCOUNT_LEVEL_SETTING_KEYS, pickAccountLevelSettings } from "./accountSettingsScope";

export {
  ACCOUNT_LEVEL_SETTING_KEYS,
  accountDisplayTitle,
  LOCAL_WORKSPACE_ID,
  readAccountRegistry,
  subscribeAccountRegistry,
  updateStoredAccountMeta,
  upsertStoredAccount,
};

export type MultiAccountActionContext = {
  lang: Language;
  accountBusy: boolean;
  setAccountBusy: (busy: boolean) => void;
  getAuthState: () => { mode: "local" | "cloud"; user: { id: string; email?: string } | null; configured: boolean } | null;
  getCurrentSettings?: () => Settings | null;
  flushPendingSave: () => Promise<unknown>;
  flushPendingSettings: () => Promise<unknown>;
  clearPendingSaves: () => void;
  flushLocalBackup: () => Promise<unknown>;
  requireCloudApi: () => Promise<CloudAuthenticationApi>;
  getCloudApi: () => Promise<CloudAuthenticationApi | null>;
  createLocalApi: (configured: boolean) => PlannerApi;
  setPlannerApi: (api: PlannerApi) => void;
  resetRemoteRevision: () => void;
  resetWorkspaceForSignOut: () => void;
  loadInitial: () => Promise<void>;
  applyAccountSettingsPatch?: (patch: Partial<Settings>) => Promise<void> | void;
  showToast: (message: string) => void;
  formatAuthError: (error: unknown, lang: Language) => string;
};

async function flushQuietly(ctx: MultiAccountActionContext) {
  try {
    await ctx.flushPendingSave();
    await ctx.flushPendingSettings();
  } catch {
    ctx.clearPendingSaves();
  }
}

export function extractAccountSettingsContinuity(settings: Settings | null | undefined): Partial<Settings> {
  return pickAccountLevelSettings(settings);
}

export async function runSwitchAccount(
  ctx: MultiAccountActionContext,
  targetAccountId: string,
  options: { skipBusyGuard?: boolean } = {},
) {
  if (ctx.accountBusy && !options.skipBusyGuard) return;
  ctx.setAccountBusy(true);
  try {
    await flushQuietly(ctx);
    const api = await ctx.requireCloudApi();
    if (!api.switchAccount) throw new Error(ctx.lang === "zh" ? "当前环境暂不支持切换账号。" : "Account switching is unavailable here.");
    await api.switchAccount(targetAccountId);
    ctx.resetRemoteRevision();
    ctx.setPlannerApi(api);
    await ctx.loadInitial();
    const target = readAccountRegistry().accounts.find((item: StoredAccountSummary) => item.id === targetAccountId);
    const label = target ? accountDisplayTitle(target) : (ctx.lang === "zh" ? "已切换账号" : "Account switched");
    ctx.showToast(ctx.lang === "zh" ? `已切换到账号 · ${label}` : `Switched account · ${label}`);
  } catch (error) {
    ctx.showToast(ctx.formatAuthError(error, ctx.lang));
  } finally {
    ctx.setAccountBusy(false);
  }
}

export async function runSwitchWorkspace(
  ctx: MultiAccountActionContext,
  targetSpaceId: string,
  label?: string,
) {
  if (ctx.accountBusy) return;
  const auth = ctx.getAuthState();
  const ownerId = auth?.mode === "cloud" ? auth.user?.id : undefined;
  if (!ownerId) return;
  ctx.setAccountBusy(true);
  try {
    const continuity = extractAccountSettingsContinuity(ctx.getCurrentSettings?.());
    await flushQuietly(ctx);
    const api = await ctx.requireCloudApi();
    if (!api.selectWorkspace) {
      throw new Error(ctx.lang === "zh" ? "当前环境暂不支持切换工作空间。" : "Workspace switching is unavailable here.");
    }
    await api.selectWorkspace(targetSpaceId, ownerId);
    ctx.resetRemoteRevision();
    ctx.setPlannerApi(api);
    await ctx.loadInitial();
    if (ctx.applyAccountSettingsPatch && Object.keys(continuity).length > 0) {
      await ctx.applyAccountSettingsPatch(continuity);
    }
    const name = label?.trim() || (targetSpaceId
      ? (ctx.lang === "zh" ? "工作空间" : "Workspace")
      : (ctx.lang === "zh" ? "默认工作空间" : "Default workspace"));
    ctx.showToast(ctx.lang === "zh" ? `已切换到工作空间 · ${name}` : `Switched workspace · ${name}`);
  } catch (error) {
    ctx.showToast(ctx.formatAuthError(error, ctx.lang));
  } finally {
    ctx.setAccountBusy(false);
  }
}

export async function runAddAccount(
  ctx: MultiAccountActionContext,
  email: string,
  password: string,
  options: { switchImmediately?: boolean } = {},
) {
  ctx.setAccountBusy(true);
  try {
    const api = await ctx.requireCloudApi();
    if (!api.addAccount) throw new Error(ctx.lang === "zh" ? "当前环境暂不支持多账号登录。" : "Multi-account sign-in is unavailable here.");
    const result = await api.addAccount(email, password);
    const addedId = result.user?.id;
    const auth = ctx.getAuthState();
    if (addedId && (options.switchImmediately || auth?.mode !== "cloud" || !auth.user)) {
      await runSwitchAccount(ctx, addedId, { skipBusyGuard: true });
    } else if (addedId) {
      ctx.showToast(ctx.lang === "zh" ? "已添加账号，可从顶栏切换器随时切换。" : "Account added. Switch anytime from the top switcher.");
    }
    return { needsEmailCheck: false };
  } finally {
    ctx.setAccountBusy(false);
  }
}

export async function runSwitchToLocalWorkspace(ctx: MultiAccountActionContext) {
  if (ctx.accountBusy) return;
  ctx.setAccountBusy(true);
  try {
    await flushQuietly(ctx);
    const api = await ctx.getCloudApi();
    ctx.setPlannerApi(ctx.createLocalApi(Boolean(api)));
    await ctx.loadInitial();
    ctx.showToast(ctx.lang === "zh" ? "已切换到本机离线工作区（云端账号仍保持登录）" : "Switched to local device workspace (cloud accounts stay signed in)");
  } catch (error) {
    ctx.showToast(error instanceof Error ? error.message : String(error));
  } finally {
    ctx.setAccountBusy(false);
  }
}

export async function runSignOutAccount(ctx: MultiAccountActionContext, targetAccountId: string) {
  if (ctx.accountBusy) return;
  ctx.setAccountBusy(true);
  try {
    const auth = ctx.getAuthState();
    const isRemovingActive = auth?.mode === "cloud" && auth?.user?.id === targetAccountId;
    if (isRemovingActive) {
      await flushQuietly(ctx);
      await ctx.flushLocalBackup();
    }
    const api = await ctx.requireCloudApi();
    const result = api.signOutAccount
      ? await api.signOutAccount(targetAccountId)
      : (isRemovingActive ? (await api.signOut?.(), { switchedToAccountId: null }) : { switchedToAccountId: undefined });
    if (isRemovingActive) {
      if (result.switchedToAccountId) {
        ctx.resetRemoteRevision();
        ctx.setPlannerApi(api);
        await ctx.loadInitial();
        const target = readAccountRegistry().accounts.find((item: StoredAccountSummary) => item.id === result.switchedToAccountId);
        ctx.showToast(ctx.lang === "zh"
          ? `已退出原账号，并自动切换到账号 · ${target ? accountDisplayTitle(target) : "下一账号"}`
          : `Signed out and switched to account · ${target ? accountDisplayTitle(target) : "next account"}`);
      } else {
        ctx.resetWorkspaceForSignOut();
        ctx.setPlannerApi(ctx.createLocalApi(true));
        await ctx.loadInitial();
      }
    } else {
      ctx.showToast(ctx.lang === "zh" ? "已退出该后台账号，当前账号不受影响。" : "Signed out background account. Active account is unchanged.");
    }
  } catch (error) {
    ctx.showToast(ctx.formatAuthError(error, ctx.lang));
  } finally {
    ctx.setAccountBusy(false);
  }
}
