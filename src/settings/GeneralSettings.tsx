import { gentleLabels, useGentlePreferences } from "../useGentlePreferences";
import { reminderKinds } from "../utils/localGentleReminders";
import { Suspense, lazy, useEffect, useState } from "react";
import { SettingActionButton, SettingDisclosure, SettingNumberInput, SettingRow, SettingSection, SettingSegments, SettingToggle } from "../components/SettingsControls";
import { ShortcutKeys } from "../components/ShortcutKeys";
import { type SettingsTarget } from "../settingsNavigation";
import type { Language, Settings } from "../types";
import { SHORTCUTS, groupShortcutsByScope, shortcutScopeLabel } from "../utils/shortcuts";
import { getShortcutHabitProgress, setShortcutNudgesMuted, subscribeShortcutHabits } from "../utils/shortcutHabits";
const AutoLaunchToggle = lazy(() => import("../components/DesktopUpdateSettings").then((module) => ({ default: module.AutoLaunchToggle })));
const DesktopUpdateControl = lazy(() => import("../components/DesktopUpdateSettings").then((module) => ({ default: module.DesktopUpdateControl })));
const AutomaticUpdatePreference = lazy(() => import("../components/DesktopUpdateSettings").then((module) => ({ default: module.AutomaticUpdatePreference })));
const BetaUpdatePreference = lazy(() => import("../components/DesktopUpdateSettings").then((module) => ({ default: module.BetaUpdatePreference })));
const DesktopDockSettings = lazy(() => import("../components/DesktopDockControls").then((module) => ({ default: module.DesktopDockSettings })));

export function GentleSettings({ scope, lang }: { scope: string; lang: Language }) {
  const { prefs, update } = useGentlePreferences(scope);
  const zh = lang === "zh";
  return <SettingSection anchor="gentle-reminders" title={zh ? "本地轻提醒" : "Local reminders"}
    description={zh ? "仅在本机的当前工作区显示，不会弹窗或更改任务。" : "Only in this workspace on this device. No pop-ups or task changes."}>
    {(["all", ...reminderKinds] as const).map(kind => {
      const label = gentleLabels[kind][zh ? 0 : 1];
      return <SettingRow key={kind} title={label} controlLayout="inline" control={
        <SettingToggle checked={!prefs.off?.[kind]} ariaLabel={label} disabled={kind !== "all" && prefs.off?.all}
          onChange={next => update(current => ({ ...current, off: { ...current.off, [kind]: !next } }))} />
      } />;
    })}
    {Object.values(prefs.hidden ?? {}).some(until => until > Date.now()) && <SettingRow title={zh ? "已忽略或稍后提醒" : "Ignored or snoozed"} control={
      <SettingActionButton onClick={() => update(current => ({ ...current, hidden: {} }))}>{zh ? "全部恢复" : "Restore all"}</SettingActionButton>
    } />}
  </SettingSection>;
}

export function GeneralSettings({
  lang,
  settings,
  onSave,
  isDesktopRuntime,
  gentleScope,
  onOpenNotifications,
  openNotifications,
  navigateSettings,
  onRestartOnboarding,
  shortcutsOpen,
  setShortcutsOpen,
}: {
  lang: Language;
  settings: Settings;
  onSave: (patch: Partial<Settings>) => void;
  isDesktopRuntime: boolean;
  gentleScope?: string;
  onOpenNotifications?: () => void;
  openNotifications: () => void;
  navigateSettings: (target: SettingsTarget) => void;
  onRestartOnboarding: () => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (value: boolean) => void;
}) {
  const shortcutGroups = groupShortcutsByScope(SHORTCUTS);
  const [habitProgress, setHabitProgress] = useState(() => getShortcutHabitProgress());
  useEffect(() => subscribeShortcutHabits(() => setHabitProgress(getShortcutHabitProgress())), []);
  const scopeLabel = (scope: Parameters<typeof shortcutScopeLabel>[0]) => shortcutScopeLabel(scope, lang);
  return (
    <>
      {isDesktopRuntime && (
        <SettingSection variant="grouped" anchor="updates" title={lang === "zh" ? "应用更新" : "App updates"}>
          <Suspense fallback={null}>
            <DesktopUpdateControl lang={lang} onNavigate={navigateSettings} />
            <AutomaticUpdatePreference lang={lang} />
            <BetaUpdatePreference lang={lang} onSave={onSave} />
          </Suspense>
        </SettingSection>
      )}
      <SettingSection variant="grouped" anchor="general-basics">
        <SettingRow
          anchor="language"
          controlLayout="inline"
          title={lang === "zh" ? "语言" : "Language"}
          control={
            <SettingSegments<Language>
              value={settings.language || lang}
              ariaLabel={lang === "zh" ? "语言" : "Language"}
              onChange={(value) => onSave({ language: value })}
              options={[
                { value: "zh", label: "中文" },
                { value: "en", label: "English" },
              ]}
            />
          }
        />
      </SettingSection>
      <SettingDisclosure anchor="general-notifications" title={lang === "zh" ? "通知" : "Notifications"}>
        <SettingRow
          anchor="notification-badge"
          controlLayout="inline"
          title={lang === "zh" ? "应用内通知角标" : "In-app notification badge"}
          control={
            <SettingToggle
              checked={settings.showInAppNotificationBadge !== false}
              ariaLabel={lang === "zh" ? "应用内通知角标" : "In-app notification badge"}
              onChange={(next) => onSave({ showInAppNotificationBadge: next })}
            />
          }
        />
        <SettingRow
          anchor="task-start-reminders"
          title={lang === "zh" ? "任务开始提醒" : "Task start reminders"}
          controlLayout="inline"
          control={<SettingToggle checked={settings.taskStartRemindersEnabled !== false}
            ariaLabel={lang === "zh" ? "任务开始提醒" : "Task start reminders"}
            onChange={next => {
              onSave({ taskStartRemindersEnabled: next });
              if (next && typeof Notification !== "undefined" && Notification.permission === "default")
                void Notification.requestPermission().catch(() => undefined);
            }} />}
        />
        <SettingRow
          anchor="task-reminder-lead"
          title={lang === "zh" ? "提前提醒" : "Advance reminder"}
          description={lang === "zh" ? "填 0 仅在任务开始时提醒。" : "Set to 0 for a reminder at start only."}
          controlLayout="inline"
          control={<SettingNumberInput
            value={settings.taskReminderLeadMinutes ?? 5}
            min={0} max={1440} step={1} commitOnBlur
            disabled={settings.taskStartRemindersEnabled === false}
            suffix={lang === "zh" ? "分钟" : "min"}
            ariaLabel={lang === "zh" ? "提前提醒（分钟）" : "Minutes before start"}
            invalidValueMessage={lang === "zh" ? "请输入 0 至 1440 的整数。" : "Enter a whole number from 0 to 1440."}
            onChange={taskReminderLeadMinutes => onSave({ taskReminderLeadMinutes })}
          />}
        />
        {onOpenNotifications && (
          <SettingRow
            anchor="notifications"
            controlLayout="inline"
            title={lang === "zh" ? "通知中心" : "Notification center"}
            control={<SettingActionButton onClick={openNotifications}>{lang === "zh" ? "打开" : "Open"}</SettingActionButton>}
          />
        )}
        {gentleScope && <GentleSettings scope={gentleScope} lang={lang} />}
      </SettingDisclosure>
      <SettingSection title={lang === "zh" ? "进阶" : "Advanced"}>
        {isDesktopRuntime && (
          <SettingDisclosure title={lang === "zh" ? "桌面窗口与启动" : "Desktop windows and startup"}>
            {window.desktopApi?.dockWindow && (
              <SettingSection
                anchor="desktop-window-settings"
                title={lang === "zh" ? "贴边栏" : "Dock"}
                variant="grouped"
              >
                <Suspense fallback={null}>
                  <DesktopDockSettings lang={lang} />
                </Suspense>
              </SettingSection>
            )}
            <SettingSection variant="grouped" anchor="portrait-window" title={lang === "zh" ? "竖屏小窗" : "Portrait window"}>
              <SettingRow
                title={lang === "zh" ? "窗口操作" : "Window controls"}
                controlLayout="inline"
                control={
                  <>
                    <SettingActionButton
                      disabled={!Boolean(window.desktopApi?.compactWindow)}
                      onClick={() => {
                        void window.desktopApi?.compactWindow?.open({ alwaysOnTop: settings.compactWindowAlwaysOnTop !== false });
                      }}
                    >
                      {lang === "zh" ? "打开" : "Open"}
                    </SettingActionButton>
                    <SettingActionButton
                      disabled={!Boolean(window.desktopApi?.compactWindow)}
                      onClick={() => {
                        void window.desktopApi?.compactWindow?.close();
                      }}
                    >
                      {lang === "zh" ? "关闭" : "Close"}
                    </SettingActionButton>
                  </>
                }
              />
              <SettingRow
                controlLayout="inline"
                title={lang === "zh" ? "竖屏小窗置顶" : "Portrait window always on top"}
                control={
                  <SettingToggle
                    checked={settings.compactWindowAlwaysOnTop !== false}
                    disabled={!Boolean(window.desktopApi?.compactWindow)}
                    ariaLabel={lang === "zh" ? "竖屏小窗置顶" : "Portrait window always on top"}
                    onChange={(next) => {
                      onSave({ compactWindowAlwaysOnTop: next });
                      void window.desktopApi?.compactWindow?.setAlwaysOnTop(next);
                    }}
                  />
                }
              />
            </SettingSection>
            <Suspense fallback={null}>
              <AutoLaunchToggle lang={lang} />
            </Suspense>
          </SettingDisclosure>
        )}

        <SettingDisclosure anchor="general-help" title={lang === "zh" ? "帮助" : "Help"}>
          <SettingRow
            anchor="restart-onboarding"
            title={lang === "zh" ? "重新开始新手指南" : "Restart onboarding guide"}
            control={<SettingActionButton onClick={onRestartOnboarding}>{lang === "zh" ? "重新开始" : "Restart"}</SettingActionButton>}
          />
          <SettingDisclosure
            anchor="shortcuts"
            title={lang === "zh" ? "快捷键参考" : "Shortcut reference"}
            open={shortcutsOpen}
            onToggle={setShortcutsOpen}
          >
            <p className="df-settings-desc">
              {lang === "zh"
                ? `本版本暂不支持自定义快捷键。已掌握 ${habitProgress.masteredIds.length} / ${habitProgress.total} 个快捷键。`
                : `Custom shortcuts are not enabled in this version. ${habitProgress.masteredIds.length} / ${habitProgress.total} mastered.`}
            </p>
            <SettingRow
              controlLayout="inline"
              title={lang === "zh" ? "快捷键习惯提示" : "Shortcut learning tips"}
              control={
                <SettingToggle
                  checked={!habitProgress.muted}
                  ariaLabel={lang === "zh" ? "快捷键习惯提示" : "Shortcut learning tips"}
                  onChange={(next) => setShortcutNudgesMuted(!next)}
                />
              }
            />
            <SettingRow
              anchor="voice-hud"
              controlLayout="inline"
              title={lang === "zh" ? "语音指令浮窗" : "Voice command HUD"}
              description={lang === "zh" ? "单击键盘输入，长按说话松开执行" : "Tap to type, hold to talk"}
              control={
                <SettingToggle
                  checked={settings.voiceHudEnabled !== false}
                  ariaLabel={lang === "zh" ? "语音指令浮窗" : "Voice command HUD"}
                  onChange={(next) => {
                    onSave({ voiceHudEnabled: next });
                    void window.desktopApi?.voiceHud?.setConfig({ enabled: next, shortcut: settings.voiceHudShortcut || "Alt+N" });
                  }}
                />
              }
            />
            {settings.voiceHudEnabled !== false && (
              <SettingRow
                anchor="voice-shortcut"
                controlLayout="inline"
                title={lang === "zh" ? "语音快捷键" : "Voice shortcut"}
                control={
                  <SettingSegments<string>
                    value={settings.voiceHudShortcut || "Alt+N"}
                    ariaLabel={lang === "zh" ? "语音快捷键" : "Voice shortcut"}
                    onChange={(shortcut) => {
                      onSave({ voiceHudShortcut: shortcut });
                      void window.desktopApi?.voiceHud?.setConfig({ enabled: true, shortcut });
                    }}
                    options={[
                      { value: "Alt+N", label: "Alt+N" },
                      { value: "Alt+Space", label: "Alt+Space" },
                      { value: "Ctrl+Shift+Space", label: "Ctrl+Shift+Space" },
                    ]}
                  />
                }
              />
            )}
            <div className="df-shortcut-reference">
              {shortcutGroups.map((group) => (
                <section key={group.scope} className="df-shortcut-group">
                  <h4>{scopeLabel(group.scope)}</h4>
                  <div className="df-shortcut-list">
                    {group.shortcuts.map((shortcut) => (
                      <div key={shortcut.id} className="df-shortcut-row">
                        <span>
                          {habitProgress.usedIds.includes(shortcut.id) ? "✓ " : ""}
                          {lang === "zh" ? shortcut.labelZh : shortcut.labelEn}
                        </span>
                        <ShortcutKeys keys={shortcut.keys} />
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </SettingDisclosure>
        </SettingDisclosure>
      </SettingSection>
    </>
  );
}
