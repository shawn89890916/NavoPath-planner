import { useEffect, useState } from "react";
import { createLocalWorkspaceApi } from "./browserFallback";
import { Button } from "./components/UiPrimitives";
import { hasPlannerContent } from "./desktopCloudSignup";
import type { Language } from "./i18n";
import type { PlannerData } from "./types";

export async function hasDevicePlansBesideEmptyCloud(
  cloud: PlannerData,
  readDevice = () => createLocalWorkspaceApi(true).getData(),
) {
  if (hasPlannerContent(cloud)) return false;
  try { return hasPlannerContent(await readDevice()); }
  catch { return false; }
}

export default function CloudWorkspaceDeviceNotice({ cloud, lang, onOpenDevice }: {
  cloud: PlannerData;
  lang: Language;
  onOpenDevice: () => Promise<void>;
}) {
  const [hasDevicePlans, setHasDevicePlans] = useState(false);
  const [switching, setSwitching] = useState(false);
  const cloudHasPlans = hasPlannerContent(cloud);
  useEffect(() => {
    let current = true;
    void hasDevicePlansBesideEmptyCloud(cloud).then(found => { if (current) setHasDevicePlans(found); });
    return () => { current = false; };
  }, [cloud]);
  if (cloudHasPlans || !hasDevicePlans) return null;
  const zh = lang === "zh";
  return (
    <div className="df-workspace-status-strip" role="status" data-notice-kind="device-plans">
      <span>{zh ? "当前账号没有规划记录，你的本机规划仍在" : "This account has no plans yet. Your plans are still on this device."}</span>
      <div className="df-workspace-status-actions">
        <Button variant="secondary" disabled={switching} onClick={() => {
          setSwitching(true);
          void onOpenDevice().finally(() => setSwitching(false));
        }}>{zh ? "打开本机工作区" : "Open device workspace"}</Button>
      </div>
    </div>
  );
}
