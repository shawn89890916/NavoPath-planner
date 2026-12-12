import { createLocalWorkspaceApi } from "./browserFallback";
import { mergePlannerData } from "./syncMerge";
import type { PlannerData } from "./types";
import { ProductIcon } from "./WorkspacePresentation";
import type { Language } from "./i18n";

export default function CloudWorkspaceError(props: {
  lang: Language;
  message: string;
  busy: boolean;
  onRetry: () => void;
  onUseLocal: () => void;
}) {
  const zh = props.lang === "zh";
  return (
    <main className="df-auth-shell">
      <section className="df-auth-card df-cloud-error-card" role="alert">
        <div className="df-auth-brand"><ProductIcon compact /><div><strong>NavoPath</strong><span>{zh ? "账户数据仍安全保存在云端" : "Your account data is still safe in the cloud"}</span></div></div>
        <h1>{zh ? "暂时无法载入工作区" : "Workspace temporarily unavailable"}</h1>
        <p>{zh ? "网络连接中断时，NavoPath 不会再打开空白账户或启动新手教程，也不会用空数据覆盖原有内容。请恢复网络后重试。" : "When the connection drops, NavoPath will no longer open a blank account or start onboarding, and it will never replace existing content with empty data. Reconnect and try again."}</p>
        {props.message && <p className="df-auth-error">{props.message}</p>}
        <div className="df-cloud-error-actions">
          <button type="button" disabled={props.busy} onClick={props.onRetry}>{props.busy ? (zh ? "正在重试…" : "Retrying…") : (zh ? "重新载入" : "Reload workspace")}</button>
          <button type="button" className="quiet" disabled={props.busy} onClick={props.onUseLocal}>{zh ? "在本机使用" : "Use this device locally"}</button>
        </div>
      </section>
    </main>
  );
}

export async function mergeDeviceIntoAccount({
  lang, getAccount, getData, confirm, flush, save, notify
}: {
  lang: Language;
  getAccount: () => string | undefined;
  getData: () => PlannerData | null;
  confirm: (message: string) => Promise<boolean | null>;
  flush: () => Promise<void>;
  save: (data: PlannerData) => Promise<void>;
  notify: (message: string) => void;
}) {
  const account = getAccount();
  if (!account || !await confirm(lang === "zh"
    ? "将本机规划合并到当前云端账户？不会上传本机设置或删除记录，本机副本会保留。"
    : "Merge this device’s plans into the current account? Local settings and deletions aren’t uploaded, and the device copy stays here.")) return;
  await flush();
  const { sync: _localDeletions, ...device } = await createLocalWorkspaceApi(true).getData();
  const cloud = getData();
  if (!cloud || getAccount() !== account) return;
  await save(mergePlannerData(cloud, device));
  await flush();
  notify(lang === "zh" ? "本机规划已合并到云端，本机副本仍保留。" : "Device plans merged into the cloud. The device copy is unchanged.");
}
