import { useEffect, useState } from "react";
import { SettingActionButton, SettingRow, SettingSection, SettingSegments, SettingToggle } from "../components/SettingsControls";
import { UiPanelLeftOpenIcon, UiPanelRightOpenIcon } from "../components/UiIcons";
import type { Language, Settings, TaskPaneSide } from "../types";

export function LayoutToolbarSettings({
  lang,
  settings,
  onSave,
  accountScope = "local",
  onCustomizeToolbar,
}: {
  lang: Language;
  settings: Settings;
  onSave: (patch: Partial<Settings>) => void;
  accountScope?: string;
  onCustomizeToolbar?: () => void;
}) {
  const zh = lang === "zh";
  const scope = accountScope && accountScope.trim() ? accountScope.trim() : "local";
  const [localOnly, setLocalOnly] = useState(() => {
    try {
      const raw = window.localStorage.getItem(`navopath:layout-local-only:${scope}`);
      return raw === "1" || raw === "true";
    } catch {
      return false;
    }
  });
  const [localTaskPaneSide, setLocalTaskPaneSide] = useState<TaskPaneSide | null>(() => {
    try {
      const raw = window.localStorage.getItem(`navopath:local-layout:${scope}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { taskPaneSide?: string };
      return parsed.taskPaneSide === "right" ? "right" : parsed.taskPaneSide === "left" ? "left" : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const sync = () => {
      try {
        const rawFlag = window.localStorage.getItem(`navopath:layout-local-only:${scope}`);
        setLocalOnly(rawFlag === "1" || rawFlag === "true");
        const rawSnap = window.localStorage.getItem(`navopath:local-layout:${scope}`);
        const parsed = rawSnap ? (JSON.parse(rawSnap) as { taskPaneSide?: string }) : null;
        setLocalTaskPaneSide(parsed?.taskPaneSide === "right" ? "right" : parsed?.taskPaneSide === "left" ? "left" : null);
      } catch {
        setLocalOnly(false);
        setLocalTaskPaneSide(null);
      }
    };
    sync();
    window.addEventListener("navopath:layout-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("navopath:layout-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, [scope]);

  const effectiveTaskPaneSide: TaskPaneSide = localOnly
    ? (localTaskPaneSide ?? "left")
    : (settings.taskPaneSide === "right" ? "right" : "left");

  const handleTaskPaneSide = (side: TaskPaneSide) => {
    void import("../toolbar/layoutScope").then(({ updateWorkspaceLayout }) => {
      updateWorkspaceLayout({ taskPaneSide: side }, { accountScope: scope, saveSettings: onSave });
      if (localOnly) setLocalTaskPaneSide(side);
    });
  };

  const handleLayoutCloudSync = (enabled: boolean) => {
    void import("../toolbar/layoutScope").then(({ setLayoutCloudSync }) => {
      setLayoutCloudSync(enabled, {
        accountScope: scope,
        currentSettings: settings,
        saveSettings: onSave,
      });
      setLocalOnly(!enabled);
    });
  };

  return (
    <SettingSection variant="grouped" title={zh ? "布局与工具栏" : "Layout & toolbar"}>
      <SettingRow
        anchor="task-pane-side"
        controlLayout="inline"
        title={zh ? "任务区位置" : "Task pane side"}
        description={zh ? "桌面端将待安排任务区停靠在左侧或右侧。" : "Dock the task list on the left or right on desktop."}
        control={
          <SettingSegments<TaskPaneSide>
            value={effectiveTaskPaneSide}
            ariaLabel={zh ? "任务区位置" : "Task pane side"}
            onChange={handleTaskPaneSide}
            options={[
              { value: "left", label: zh ? "左侧" : "Left", icon: <UiPanelLeftOpenIcon size={14} /> },
              { value: "right", label: zh ? "右侧" : "Right", icon: <UiPanelRightOpenIcon size={14} /> },
            ]}
          />
        }
      />
      <SettingRow
        anchor="layout-toolbar"
        controlLayout="inline"
        title={zh ? "顶栏工具栏" : "Toolbar"}
        description={zh ? "拖拽排列原生按钮、插件入口、弹性空白与分隔线。" : "Arrange built-in controls, plugin entries, spacers, and dividers."}
        control={
          <>
            {onCustomizeToolbar && (
              <SettingActionButton onClick={onCustomizeToolbar}>
                {zh ? "自定义界面" : "Customize workspace"}
              </SettingActionButton>
            )}
            <SettingActionButton
              onClick={() => {
                void import("../toolbar/layoutScope").then(({ resetWorkspaceToolbarLayout }) => {
                  resetWorkspaceToolbarLayout({ accountScope: scope, saveSettings: onSave });
                });
              }}
            >
              {zh ? "恢复默认" : "Reset"}
            </SettingActionButton>
          </>
        }
      />
      <SettingRow
        anchor="layout-sync"
        controlLayout="inline"
        title={zh ? "同步布局与工具栏到云端" : "Sync layout & toolbar to cloud"}
        description={zh
          ? "关闭后，顶栏、任务区与时间轴布局仅保存在本机，不会同步或覆盖其他设备。"
          : "When off, toolbar, task pane and timeline layouts stay on this device only without syncing to other devices."}
        control={
          <SettingToggle
            checked={!localOnly}
            ariaLabel={zh ? "同步布局与工具栏到云端" : "Sync layout & toolbar to cloud"}
            onChange={handleLayoutCloudSync}
          />
        }
      />
    </SettingSection>
  );
}
