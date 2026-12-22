import type { Dispatch, SetStateAction } from "react";
import {
  accountDisplayTitle,
  LOCAL_WORKSPACE_ID,
  readAccountRegistry,
  subscribeAccountRegistry,
  updateStoredAccountMeta,
  upsertStoredAccount,
} from "./accountManager";
import type { SecondaryWorkspaceState } from "./components/SecondaryWorkspaceTasks";
import type { CloudAuthenticationApi } from "./browserFallback";
import type { Language, PlannerApi, PlannerData, Settings, StoredAccountSummary, Task } from "./types";

export {
  accountDisplayTitle,
  LOCAL_WORKSPACE_ID,
  readAccountRegistry,
  subscribeAccountRegistry,
  updateStoredAccountMeta,
  upsertStoredAccount,
};

export type MultiAccountActionContext = {
  lang: Language;
  today: string;
  accountBusy: boolean;
  setAccountBusy: (busy: boolean) => void;
  getAuthState: () => { mode: "local" | "cloud"; user: { id: string; email?: string } | null; configured: boolean } | null;
  getViewingWorkspaceId: () => string | null;
  setViewingWorkspaceId: (id: string | null) => void;
  secondaryWorkspaces: Record<string, SecondaryWorkspaceState>;
  setSecondaryWorkspaces: Dispatch<SetStateAction<Record<string, SecondaryWorkspaceState>>>;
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
  readBootstrapCache: (accountId: string) => { data?: PlannerData; settings?: Settings } | null | undefined;
  writeBootstrapCache: (data: PlannerData, settings: Settings, accountId: string, opts?: { remoteRevision?: number }) => void;
  nowIso: () => string;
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
    ctx.setViewingWorkspaceId(null);
    ctx.setPlannerApi(api);
    await ctx.loadInitial();
    const target = readAccountRegistry().accounts.find((item: StoredAccountSummary) => item.id === targetAccountId);
    const label = target ? accountDisplayTitle(target) : (ctx.lang === "zh" ? "已切换工作区" : "Workspace switched");
    ctx.showToast(ctx.lang === "zh" ? `已切换到工作区 · ${label}` : `Switched workspace · ${label}`);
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
    if (!api.addAccount) throw new Error(ctx.lang === "zh" ? "当前环境暂不支持多账号登录。" : "Multi-account login is unavailable here.");
    const result = await api.addAccount(email, password);
    if (result.needsEmailCheck) return { needsEmailCheck: true };
    const addedId = result.user?.id;
    const auth = ctx.getAuthState();
    if (addedId && (options.switchImmediately || auth?.mode !== "cloud" || !auth.user)) {
      await runSwitchAccount(ctx, addedId, { skipBusyGuard: true });
    } else if (addedId) {
      ctx.showToast(ctx.lang === "zh" ? "已同时登录新账号，可在任务区直接切换查看该工作区。" : "Signed in alongside your current account. Switch or view it anytime in Tasks.");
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
    ctx.setViewingWorkspaceId(null);
    const api = await ctx.getCloudApi();
    ctx.setPlannerApi(ctx.createLocalApi(Boolean(api)));
    await ctx.loadInitial();
    ctx.showToast(ctx.lang === "zh" ? "已切换到本机工作区（云端账号仍保持登录）" : "Switched to device workspace (cloud accounts stay signed in)");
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
    ctx.setSecondaryWorkspaces((current) => {
      if (!(targetAccountId in current)) return current;
      const next = { ...current };
      delete next[targetAccountId];
      return next;
    });
    if (ctx.getViewingWorkspaceId() === targetAccountId) ctx.setViewingWorkspaceId(null);
    if (isRemovingActive) {
      if (result.switchedToAccountId) {
        ctx.resetRemoteRevision();
        ctx.setPlannerApi(api);
        await ctx.loadInitial();
        const target = readAccountRegistry().accounts.find((item: StoredAccountSummary) => item.id === result.switchedToAccountId);
        ctx.showToast(ctx.lang === "zh"
          ? `已退出原账号，并自动切换到 · ${target ? accountDisplayTitle(target) : "下一工作区"}`
          : `Signed out and switched to · ${target ? accountDisplayTitle(target) : "next workspace"}`);
      } else {
        ctx.resetWorkspaceForSignOut();
        ctx.setPlannerApi(ctx.createLocalApi(true));
        await ctx.loadInitial();
      }
    } else {
      ctx.showToast(ctx.lang === "zh" ? "已退出该后台账号，当前工作区不受影响。" : "Signed out background account. Active workspace is unchanged.");
    }
  } catch (error) {
    ctx.showToast(ctx.formatAuthError(error, ctx.lang));
  } finally {
    ctx.setAccountBusy(false);
  }
}

export async function runLoadSecondaryWorkspace(ctx: MultiAccountActionContext, workspaceId: string, force = false) {
  if (workspaceId === LOCAL_WORKSPACE_ID) {
    ctx.setSecondaryWorkspaces((current) => ({
      ...current,
      [workspaceId]: { workspaceId, data: current[workspaceId]?.data ?? null, loading: true, error: "", source: "local" },
    }));
    try {
      const localData = await ctx.createLocalApi(true).getData();
      ctx.setSecondaryWorkspaces((current) => ({
        ...current,
        [workspaceId]: { workspaceId, data: localData, loading: false, error: "", source: "local" },
      }));
    } catch (error) {
      ctx.setSecondaryWorkspaces((current) => ({
        ...current,
        [workspaceId]: { workspaceId, data: current[workspaceId]?.data ?? null, loading: false, error: error instanceof Error ? error.message : String(error), source: "local" },
      }));
    }
    return;
  }

  const cached = ctx.readBootstrapCache(workspaceId);
  ctx.setSecondaryWorkspaces((current) => ({
    ...current,
    [workspaceId]: {
      workspaceId,
      data: cached?.data ?? current[workspaceId]?.data ?? null,
      loading: true,
      error: "",
      source: cached?.data ? "cache" : current[workspaceId]?.source,
    },
  }));
  try {
    const api = await ctx.requireCloudApi();
    if (!api.getSecondaryAccountWorkspace) throw new Error(ctx.lang === "zh" ? "无法读取该工作区。" : "Unable to load this workspace.");
    const result = await api.getSecondaryAccountWorkspace(workspaceId, { force });
    ctx.writeBootstrapCache(result.data, result.settings, workspaceId, { remoteRevision: result.revision });
    ctx.setSecondaryWorkspaces((current) => ({
      ...current,
      [workspaceId]: { workspaceId, data: result.data, loading: false, error: "", source: "cloud" },
    }));
  } catch (error) {
    ctx.setSecondaryWorkspaces((current) => ({
      ...current,
      [workspaceId]: {
        workspaceId,
        data: current[workspaceId]?.data ?? cached?.data ?? null,
        loading: false,
        error: ctx.formatAuthError(error, ctx.lang),
        source: current[workspaceId]?.source ?? (cached?.data ? "cache" : undefined),
      },
    }));
  }
}

export async function runToggleSecondaryTask(ctx: MultiAccountActionContext, workspaceId: string, taskId: string) {
  const currentState = ctx.secondaryWorkspaces[workspaceId];
  if (!currentState?.data) return;
  const nowIso = ctx.nowIso();
  const nextTasks = currentState.data.tasks.map((task) => task.id === taskId
    ? { ...task, completed: !task.completed, completedAt: !task.completed ? nowIso : undefined, updatedAt: nowIso }
    : task);
  const nextData: PlannerData = { ...currentState.data, tasks: nextTasks, savedAt: nowIso };
  ctx.setSecondaryWorkspaces((current) => ({
    ...current,
    [workspaceId]: { ...current[workspaceId], data: nextData },
  }));
  try {
    if (workspaceId === LOCAL_WORKSPACE_ID) {
      await ctx.createLocalApi(true).saveData(nextData);
    } else {
      const api = await ctx.requireCloudApi();
      const saved = await api.saveSecondaryAccountData?.(workspaceId, nextData);
      if (saved) {
        ctx.setSecondaryWorkspaces((current) => ({
          ...current,
          [workspaceId]: { ...current[workspaceId], data: saved },
        }));
        const cached = ctx.readBootstrapCache(workspaceId);
        if (cached?.settings) ctx.writeBootstrapCache(saved, cached.settings, workspaceId);
      }
    }
  } catch (error) {
    ctx.showToast(ctx.formatAuthError(error, ctx.lang));
    void runLoadSecondaryWorkspace(ctx, workspaceId, true);
  }
}

export async function runSwitchFromSecondary(ctx: MultiAccountActionContext, workspaceId: string) {
  if (workspaceId === LOCAL_WORKSPACE_ID) await runSwitchToLocalWorkspace(ctx);
  else await runSwitchAccount(ctx, workspaceId);
}

export function buildCopiedSecondaryTask(sourceTask: Task, today: string, nowIso: string): Task {
  return {
    ...sourceTask,
    id: `task_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
    projectId: undefined,
    completed: false,
    completedAt: undefined,
    plannedForDate: today,
    executionLane: "candidate",
    timelineRecords: [],
    scheduledDate: undefined,
    scheduledStart: undefined,
    scheduledEnd: undefined,
    executionStatus: undefined,
    caldav: undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
