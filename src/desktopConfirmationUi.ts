import { createLocalWorkspaceApi, usesLocalPreview, type CloudAuthenticationApi } from "./browserFallback";
import type { Language } from "./i18n";
import type { PlannerApi } from "./types";

type UiOptions = {
  lang: Language;
  cloud: () => Promise<CloudAuthenticationApi>;
  enter: (api: PlannerApi, fromLocalDevice?: boolean) => Promise<void>;
  flush: () => Promise<unknown>;
  onBusy: (busy: boolean) => void;
  onError: (error: string) => void;
  onConfirmed: () => void;
  notify: (message: string) => void;
};

export async function runDesktopEmailConfirmation(code: string, opts: UiOptions) {
  const { lang } = opts;
  opts.onBusy(true);
  opts.onError("");
  try {
    const api = await opts.cloud();
    if (!api.completeDesktopEmailConfirmation) return;
    const activeApi = window.plannerApi;
    const isLocal = !activeApi?.offlineWorkspaceAccount && !usesLocalPreview()
      && !(await activeApi?.getAuthState?.())?.user;
    if (isLocal) await opts.flush();
    const device = isLocal ? await createLocalWorkspaceApi(true).getData() : null;
    const result = await api.completeDesktopEmailConfirmation(code, device);
    opts.onConfirmed();
    if (isLocal && result.importedLocal) {
      const { syncLocalSettingsAfterDesktopSignup } = await import("./CloudWorkspaceError");
      const synced = await syncLocalSettingsAfterDesktopSignup(result.accountId, api, () => result.accountId);
      await opts.enter(api);
      synced.restore();
    } else {
      await opts.enter(api, isLocal);
    }
    opts.notify(result.importedLocal
      ? (lang === "zh" ? "邮箱已确认并登录，本机规划已同步" : "Email confirmed, signed in, and device plans synced")
      : (lang === "zh" ? "邮箱已确认，已登录 NavoPath" : "Email confirmed. You’re signed in to NavoPath"));
  } catch {
    const message = lang === "zh" ? "无法完成桌面确认，请在发起注册的设备重试，或确认邮箱后用密码登录" : "Could not finish desktop confirmation. Try the device you registered on, or sign in with your password after confirming your email.";
    opts.onError(message);
    opts.notify(message);
  } finally {
    opts.onBusy(false);
  }
}
