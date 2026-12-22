import { workspaceScope } from "./workspaceScope";
import { createLocalWorkspaceApi, getCloudAuthenticationApi } from "./browserFallback";
import { readLatestAccountCopy } from "./localAutoBackup";
import type { BootstrapCache } from "./syncBootstrap";

export async function resolveOfflineWorkspace({
  expectedAccount, readCache, current,
}: {
  expectedAccount?: string;
  readCache: (accountId: string) => BootstrapCache | null;
  current: () => boolean;
}) {
  const cloud = await getCloudAuthenticationApi();
  const accountId = await cloud?.getOfflineWorkspaceAccount?.();
  if (!accountId || (expectedAccount && expectedAccount !== accountId) || !current()) return null;
  const copy = readCache(accountId) ?? await readLatestAccountCopy(workspaceScope(accountId)).catch(() => null);
  if (!copy || !current() || await cloud?.getOfflineWorkspaceAccount?.() !== accountId || !current()) return null;
  return createLocalWorkspaceApi(true, false, undefined, { accountId: workspaceScope(accountId), copy });
}
