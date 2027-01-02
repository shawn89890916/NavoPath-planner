import { useEffect, useState, useSyncExternalStore } from "react";
import {
  SettingActionButton,
  SettingAnchor,
  SettingColorInput,
  SettingDisclosure,
  SettingNumberInput,
  SettingRow,
  SettingSection,
  SettingSegments,
  SettingSelect,
  SettingToggle,
  useSettingsSearchAnchors,
} from "../components/SettingsControls";
import { getTimerModeRevision, getTimerModes, subscribeTimerModes } from "../extensions/timers";
import { DEFAULT_WIDGET_APPEARANCE, normalizeWidgetAppearance } from "../widget/widgetPreferences";
import { normalizeWidgetTimerPreferences } from "../widget/widgetTimer";

import type { UtilityPanelProps } from "../SettingsPanel";

export default function WidgetSettings({
  lang,
  settings,
  onSave,
  onWidgetAction,
  widgetColorScheme,
  setWidgetColorScheme,
}: Pick<UtilityPanelProps, "lang" | "settings" | "onSave" | "onWidgetAction"> & {
  widgetColorScheme: "light" | "dark";
  setWidgetColorScheme: (scheme: "light" | "dark") => void;
}) {
  const widgetAppearance = normalizeWidgetAppearance(settings.widgetAppearance);
  const searchAnchors = useSettingsSearchAnchors();
  useSyncExternalStore(subscribeTimerModes, getTimerModeRevision);
  const widgetTimerSettings = normalizeWidgetTimerPreferences(settings.widgetTimerPreferences);
  const [widgetTimerDraft, setWidgetTimerDraft] = useState(widgetTimerSettings);
  const widgetTimerDirty =
    widgetTimerDraft.mode !== widgetTimerSettings.mode || widgetTimerDraft.countdownSeconds !== widgetTimerSettings.countdownSeconds;
  useEffect(() => {
    setWidgetTimerDraft(widgetTimerSettings);
  }, [settings.widgetTimerPreferences]);
  const saveWidgetAppearance = (patch: Parameters<typeof normalizeWidgetAppearance>[0]) =>
    onSave({
      widgetAppearance: normalizeWidgetAppearance({ ...widgetAppearance, ...patch }),
      widgetAppearanceMigrated: true,
    });
  const saveWidgetThemeColor = (theme: "light" | "dark", patch: Partial<typeof widgetAppearance.light>) =>
    saveWidgetAppearance({
      [theme]: { ...widgetAppearance[theme], ...patch },
    });
  const updateWidgetTimerDraft = (patch: Partial<typeof widgetTimerDraft>) =>
    setWidgetTimerDraft(normalizeWidgetTimerPreferences({ ...widgetTimerDraft, ...patch }));
  return (
    <>
      {" "}
      <SettingSection variant="grouped" anchor="desktop-widget" title={lang === "zh" ? "桌面小组件" : "Desktop widget"}>
        <SettingRow
          title={lang === "zh" ? "窗口操作" : "Window controls"}
          control={
            <>
              <SettingActionButton
                onClick={() => {
                  void window.desktopApi?.widget?.open();
                }}
              >
                {lang === "zh" ? "打开" : "Open"}
              </SettingActionButton>
              <SettingActionButton
                onClick={() => {
                  void window.desktopApi?.widget?.close();
                }}
              >
                {lang === "zh" ? "关闭" : "Close"}
              </SettingActionButton>
            </>
          }
        />
        <SettingRow
          title={lang === "zh" ? "启动时自动打开" : "Open widget on launch"}
          control={
            <SettingToggle
              checked={settings.widgetOpenOnLaunch === true}
              disabled={!Boolean(window.desktopApi?.widget)}
              ariaLabel={lang === "zh" ? "启动时自动打开" : "Open widget on launch"}
              onChange={(next) => onSave({ widgetOpenOnLaunch: next })}
            />
          }
        />
        <SettingRow
          title={lang === "zh" ? "始终置顶" : "Always on top"}
          control={
            <SettingToggle
              checked={settings.widgetAlwaysOnTop !== false}
              disabled={!Boolean(window.desktopApi?.widget)}
              ariaLabel={lang === "zh" ? "始终置顶" : "Always on top"}
              onChange={(next) => {
                onSave({ widgetAlwaysOnTop: next });
                void window.desktopApi?.widget?.setAlwaysOnTop(next);
              }}
            />
          }
        />
      </SettingSection>
      <SettingSection title={lang === "zh" ? "进阶" : "Advanced"}>
        <SettingDisclosure title={lang === "zh" ? "自定义小组件外观" : "Customize widget appearance"}>
          <SettingSection variant="grouped" title={lang === "zh" ? "小组件外观" : "Widget appearance"}>
            <SettingRow
              title={lang === "zh" ? "背景透明度" : "Background opacity"}
              description={
                lang === "zh" ? "只调整纸面背景，文字和计时始终清晰显示。" : "Adjusts only the paper background; text and timer remain visible."
              }
              control={
                <SettingNumberInput
                  value={Math.round(widgetAppearance.opacity * 100)}
                  min={0}
                  max={100}
                  step={1}
                  suffix="%"
                  ariaLabel={lang === "zh" ? "小组件背景透明度" : "Widget background opacity"}
                  onChange={(value) => saveWidgetAppearance({ opacity: value / 100 })}
                />
              }
            />
            <SettingRow
              anchor="widget-font"
              title={lang === "zh" ? "字体" : "Font family"}
              control={
                <SettingSelect
                  value={widgetAppearance.fontFamily}
                  ariaLabel={lang === "zh" ? "小组件字体" : "Widget font family"}
                  onChange={(fontFamily) => saveWidgetAppearance({ fontFamily })}
                  options={[
                    { value: "system-ui, sans-serif", label: lang === "zh" ? "系统字体" : "System" },
                    { value: "Inter, system-ui, sans-serif", label: "Inter" },
                    { value: "Georgia, serif", label: lang === "zh" ? "衬线字体" : "Serif" },
                    { value: "ui-monospace, monospace", label: lang === "zh" ? "等宽字体" : "Monospace" },
                  ]}
                />
              }
            />
            <SettingRow
              title={lang === "zh" ? "字号比例" : "Font scale"}
              control={
                <SettingNumberInput
                  value={widgetAppearance.fontScale}
                  min={0.5}
                  max={2}
                  step={0.05}
                  suffix="×"
                  ariaLabel={lang === "zh" ? "小组件字号比例" : "Widget font scale"}
                  onChange={(fontScale) => saveWidgetAppearance({ fontScale })}
                />
              }
            />
          </SettingSection>
          <SettingSection variant="grouped" title={lang === "zh" ? "小组件配色" : "Widget colors"}>
            <SettingRow
              anchor={`widget-${widgetColorScheme}`}
              title={lang === "zh" ? "编辑配色方案" : "Color scheme to edit"}
              control={
                <SettingSegments
                  value={widgetColorScheme}
                  ariaLabel={lang === "zh" ? "编辑配色方案" : "Color scheme to edit"}
                  onChange={setWidgetColorScheme}
                  options={[
                    { value: "light", label: lang === "zh" ? "浅色" : "Light" },
                    { value: "dark", label: lang === "zh" ? "深色" : "Dark" },
                  ]}
                />
              }
            />
            {(() => {
              const renderSchemeColors = (theme: "light" | "dark") => {
                const themeName = theme === "light" ? (lang === "zh" ? "浅色" : "Light") : lang === "zh" ? "深色" : "Dark";
                const colors = widgetAppearance[theme];
                return (
                  <SettingAnchor key={theme} anchor={`widget-${theme}`}>
                    <SettingRow
                      anchor={`widget-${theme}-background`}
                      title={lang === "zh" ? `${themeName}背景` : `${themeName} background`}
                      control={
                        <SettingColorInput
                          value={colors.backgroundColor}
                          ariaLabel={lang === "zh" ? `${themeName}背景颜色` : `${themeName} background color`}
                          onChange={(backgroundColor) => saveWidgetThemeColor(theme, { backgroundColor })}
                        />
                      }
                    />
                    <SettingRow
                      anchor={`widget-${theme}-text`}
                      title={lang === "zh" ? `${themeName}文字` : `${themeName} text`}
                      control={
                        <SettingColorInput
                          value={colors.fontColor}
                          ariaLabel={lang === "zh" ? `${themeName}文字颜色` : `${themeName} text color`}
                          onChange={(fontColor) => saveWidgetThemeColor(theme, { fontColor })}
                        />
                      }
                    />
                    <SettingRow
                      anchor={`widget-${theme}-timer`}
                      title={lang === "zh" ? `${themeName}计时` : `${themeName} timer`}
                      control={
                        <SettingColorInput
                          value={colors.timerColor}
                          ariaLabel={lang === "zh" ? `${themeName}计时颜色` : `${themeName} timer color`}
                          onChange={(timerColor) => saveWidgetThemeColor(theme, { timerColor })}
                        />
                      }
                    />
                    <SettingRow
                      anchor={`widget-${theme}-overrun`}
                      title={lang === "zh" ? `${themeName}超时` : `${themeName} overrun`}
                      control={
                        <SettingColorInput
                          value={colors.overrunColor}
                          ariaLabel={lang === "zh" ? `${themeName}超时颜色` : `${themeName} overrun color`}
                          onChange={(overrunColor) => saveWidgetThemeColor(theme, { overrunColor })}
                        />
                      }
                    />
                  </SettingAnchor>
                );
              };
              return searchAnchors ? (["light", "dark"] as const).map(renderSchemeColors) : renderSchemeColors(widgetColorScheme);
            })()}
          </SettingSection>
        </SettingDisclosure>
        <SettingDisclosure title={lang === "zh" ? "小组件计时器" : "Widget timer"}>
          <SettingRow
            anchor="widget-timer"
            title={lang === "zh" ? "计时模式" : "Timer mode"}
            description={
              !["stopwatch", "countdown"].includes(widgetTimerDraft.mode)
                ? lang === "zh"
                  ? "请在插件设置中配置此计时模式。"
                  : "Configure this timer mode in Plugin settings."
                : undefined
            }
            control={
              <SettingSelect
                value={widgetTimerDraft.mode}
                ariaLabel={lang === "zh" ? "小组件计时模式" : "Widget timer mode"}
                onChange={(mode) => updateWidgetTimerDraft({ mode })}
                options={getTimerModes().map((provider) => ({ value: provider.mode, label: provider[lang] }))}
              />
            }
          />
          {widgetTimerDraft.mode === "countdown" && (
            <SettingRow
              title={lang === "zh" ? "倒计时时长" : "Countdown duration"}
              control={
                <SettingNumberInput
                  value={Math.round(widgetTimerDraft.countdownSeconds / 60)}
                  min={1}
                  max={1440}
                  step={1}
                  suffix={lang === "zh" ? "分钟" : "min"}
                  ariaLabel={lang === "zh" ? "倒计时时长" : "Countdown duration"}
                  onChange={(minutes) => updateWidgetTimerDraft({ countdownSeconds: minutes * 60 })}
                />
              }
            />
          )}
          {widgetTimerDirty && (
            <SettingRow
              title={lang === "zh" ? "计时设置尚未保存" : "Unsaved timer settings"}
              control={
                <>
                  <SettingActionButton disabled={!widgetTimerDirty} onClick={() => setWidgetTimerDraft(widgetTimerSettings)}>
                    {lang === "zh" ? "取消" : "Cancel"}
                  </SettingActionButton>
                  <SettingActionButton
                    tone="primary"
                    disabled={!widgetTimerDirty}
                    onClick={() => onWidgetAction({ type: "saveTimerSettings", draft: widgetTimerDraft })}
                  >
                    {lang === "zh" ? "保存" : "Save"}
                  </SettingActionButton>
                </>
              }
            />
          )}
          <SettingRow
            title={lang === "zh" ? "重置当前计时" : "Reset current timer"}
            control={
              <SettingActionButton onClick={() => onWidgetAction({ type: "resetWidgetTimer", draft: widgetTimerSettings })}>
                {lang === "zh" ? "重置" : "Reset"}
              </SettingActionButton>
            }
          />
        </SettingDisclosure>
        <SettingDisclosure title={lang === "zh" ? "恢复小组件默认设置" : "Restore widget defaults"}>
          <SettingRow
            anchor="widget-reset"
            title={lang === "zh" ? "恢复默认外观" : "Restore default appearance"}
            control={
              <SettingActionButton
                onClick={() => onSave({ widgetAppearance: structuredClone(DEFAULT_WIDGET_APPEARANCE), widgetAppearanceMigrated: true })}
              >
                {lang === "zh" ? "恢复" : "Restore"}
              </SettingActionButton>
            }
          />
          <SettingRow
            title={lang === "zh" ? "重置位置与尺寸" : "Reset position and size"}
            description={
              lang === "zh"
                ? "恢复为 400 × 80，并放回屏幕内的默认位置。"
                : "Restore 400 × 80 and return the widget to its default on-screen position."
            }
            control={
              <SettingActionButton
                disabled={!Boolean(window.desktopApi?.widget)}
                onClick={() => {
                  void window.desktopApi?.widget?.setBounds({ x: 80, y: 80, width: 400, height: 80 });
                }}
              >
                {lang === "zh" ? "重置" : "Reset"}
              </SettingActionButton>
            }
          />
        </SettingDisclosure>
      </SettingSection>
    </>
  );
}
