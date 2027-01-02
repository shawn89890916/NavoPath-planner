import { Suspense, lazy, useState } from "react";
import { SettingActionButton, SettingDisclosure, SettingRow, SettingSection, SettingSegments, SettingSlider, useSettingsSearchAnchors } from "../components/SettingsControls";
import ThemePresetSettings from "../components/ThemePresetSettings";
import { UiMonitorIcon, UiMoonIcon, UiPlusIcon, UiSunIcon } from "../components/UiIcons";
import { extensionService } from "../extensions/service";
import { t } from "../i18n";
import { applyMotionPreference, readMotionPreference, type MotionPreference } from "../motion";
import type { Language, Settings } from "../types";
import { accentColorInk, buildThemePreferencePatch, getThemePreference, type EffectiveTheme } from "../utils/theme";
const ExtensionSettings = lazy(() => import("../extensions/ExtensionSettings").then((module) => ({ default: module.ExtensionSettings })));
const LayoutToolbarSettings = lazy(() => import("./LayoutToolbarSettings").then((module) => ({ default: module.LayoutToolbarSettings })));
const ACCENT_PRESETS = ["#D7816A", "#584D3D", "#7EA172", "#0F0326", "#BE185D", "#D97706", "#2563EB"];
function ThemeAccentSetting({
  presets,
  value,
  onChange,
  lang,
  dark,
}: {
  dark: boolean;
  presets: string[];
  value: string;
  onChange: (color: string) => void;
  lang: Language;
}) {
  const active = value.toLowerCase();
  const preview = (color: string) => (dark ? accentColorInk(color) : color);
  const custom = Boolean(value) && !presets.some((color) => color.toLowerCase() === active);
  const customLabel = lang === "zh" ? "自定义强调色" : "Custom accent color";
  return (
    <div className="df-settings-accent-swatches" role="group" aria-label={lang === "zh" ? "强调色" : "Accent color"}>
      {presets.map((color) => (
        <button
          key={color}
          type="button"
          className="df-settings-accent-swatch"
          aria-label={color}
          aria-pressed={color.toLowerCase() === active}
          onClick={() => onChange(color)}
        >
          <span aria-hidden="true" style={{ backgroundColor: preview(color) }} />
        </button>
      ))}
      <label className="df-settings-accent-swatch df-settings-accent-swatch--custom" data-selected={custom}>
        <input type="color" aria-label={customLabel} value={value || "#584D3D"} onChange={(event) => onChange(event.target.value)} />
        <span aria-hidden="true" style={custom ? { backgroundColor: preview(value) } : undefined}>
          <UiPlusIcon size={13} />
        </span>
      </label>
    </div>
  );
}
export function AppearanceSettings({
  lang,
  settings,
  onSave,
  extensionSnapshot,
  effectiveTheme,
  selectedAccent,
  saveAccent,
  accountScope = "local",
  onCustomizeToolbar,
}: {
  lang: Language;
  settings: Settings;
  onSave: (patch: Partial<Settings>) => void;
  extensionSnapshot: ReturnType<typeof extensionService.getSnapshot>;
  effectiveTheme: EffectiveTheme;
  selectedAccent: string;
  saveAccent: (color: string) => void;
  accountScope?: string;
  onCustomizeToolbar?: () => void;
}) {
  const [motionPreference, setMotionPreference] = useState<MotionPreference>(() => readMotionPreference());
  const searchAnchors = useSettingsSearchAnchors();
  const showLayoutToolbar = !searchAnchors || searchAnchors.has("task-pane-side") || searchAnchors.has("layout-toolbar");
  const showThemes = !searchAnchors || searchAnchors.has("surface-style") || searchAnchors.has("themes");
  return (
    <>
      <SettingSection variant="grouped" title={lang === "zh" ? "界面" : "Interface"}>
        <SettingRow
          anchor="theme"
          controlLayout="inline"
          title={t(lang, "settings.uiMode")}
          control={
            <SettingSegments<"light" | "dark" | "system">
              value={getThemePreference(settings)}
              ariaLabel={t(lang, "settings.uiMode")}
              onChange={(value) => onSave(buildThemePreferencePatch(value))}
              options={[
                { value: "light", label: t(lang, "settings.light"), icon: <UiSunIcon size={14} /> },
                { value: "dark", label: t(lang, "settings.dark"), icon: <UiMoonIcon size={14} /> },
                { value: "system", label: lang === "zh" ? "跟随系统" : "System", icon: <UiMonitorIcon size={14} /> },
              ]}
            />
          }
        />
        <SettingRow
          anchor="accent-colors"
          layout="stacked"
          title={
            <span className="df-theme-accent-heading">
              {lang === "zh" ? "强调色" : "Accent color"}
              <span className="df-settings-accent-dot" aria-hidden="true" />
              {selectedAccent && (
                <SettingActionButton onClick={() => saveAccent("")}>
                  {lang === "zh" ? "恢复默认" : "Reset to default"}
                </SettingActionButton>
              )}
            </span>
          }
          control={
            <ThemeAccentSetting lang={lang} presets={ACCENT_PRESETS} dark={effectiveTheme === "dark"} value={selectedAccent} onChange={saveAccent} />
          }
        />
      </SettingSection>
      {showLayoutToolbar && (
        <Suspense fallback={null}>
          <LayoutToolbarSettings
            lang={lang}
            settings={settings}
            onSave={onSave}
            accountScope={accountScope}
            onCustomizeToolbar={onCustomizeToolbar}
          />
        </Suspense>
      )}
      <SettingSection title={lang === "zh" ? "进阶" : "Advanced"}>
        {showThemes && (
          <SettingDisclosure title={lang === "zh" ? "主题管理" : "Manage themes"}>
            <Suspense fallback={null}>
              <ExtensionSettings
                lang={lang}
                kind="theme"
                appearanceCatalog
                themePresetManaged
                legacyLiquidGlass={settings.surfaceStyle === "liquid-glass"}
                onThemeSelection={() => {
                  if (settings.surfaceStyle === "liquid-glass") onSave({ surfaceStyle: "flat" });
                }}
              />
            </Suspense>
          </SettingDisclosure>
        )}
        <SettingDisclosure title={lang === "zh" ? "字体" : "Typography"}>
          <SettingRow
            anchor="typography"
            controlLayout="inline"
            title={lang === "zh" ? "字体风格" : "Typography"}
            control={
              <SettingSegments<Settings["typographyStyle"]>
                value={settings.typographyStyle || "editorial"}
                ariaLabel={lang === "zh" ? "字体风格" : "Typography"}
                onChange={(value) => onSave({ typographyStyle: value })}
                options={[
                  { value: "editorial", label: lang === "zh" ? "编辑衬线" : "Editorial Serif" },
                  { value: "balanced", label: lang === "zh" ? "平衡混排" : "Balanced" },
                  { value: "sans", label: lang === "zh" ? "现代无衬线" : "Modern Sans" },
                ]}
              />
            }
          />
          <SettingRow
            anchor="timeline-font"
            controlLayout="range"
            title={lang === "zh" ? "时间轴字体大小" : "Timeline font size"}
            control={
              <SettingSlider
                min={0.85}
                max={1.3}
                step={0.05}
                value={settings.timelineFontScale ?? 1}
                ariaLabel={lang === "zh" ? "时间轴字体大小" : "Timeline font size"}
                displayValue={Math.round((settings.timelineFontScale ?? 1) * 100) + "%"}
                onChange={(timelineFontScale) => onSave({ timelineFontScale })}
              />
            }
          />
        </SettingDisclosure>
        <SettingDisclosure title={lang === "zh" ? "圆角与动效" : "Corners and motion"}>
          <ThemePresetSettings lang={lang} settings={settings} busy={extensionSnapshot.busy} onSave={onSave} />
          <SettingRow
            anchor="motion-preference"
            controlLayout="inline"
            title={lang === "zh" ? "动效强度" : "Motion intensity"}
            control={
              <SettingSegments<MotionPreference>
                value={motionPreference}
                ariaLabel={lang === "zh" ? "动效强度" : "Motion intensity"}
                onChange={(value) => {
                  applyMotionPreference(value);
                  setMotionPreference(value);
                }}
                options={[
                  { value: "off", label: lang === "zh" ? "关闭" : "Off" },
                  { value: "standard", label: lang === "zh" ? "标准" : "Standard" },
                  { value: "rich", label: lang === "zh" ? "丰富" : "Rich" },
                ]}
              />
            }
          />
        </SettingDisclosure>
      </SettingSection>
    </>
  );
}
