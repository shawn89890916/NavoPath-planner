import { useState } from "react";
import type { Language, Settings } from "../types";
import { extensionService } from "../extensions/service";
import { selectedThemePreset, themeCorners } from "../themeCorners";
import { SettingNumberInput, SettingRow, SettingSection, SettingSelect, SettingSlider } from "./SettingsControls";

export default function ThemePresetSettings({ lang, settings, busy, onSave }: { lang: Language; settings: Settings; busy: boolean; onSave: (patch: Partial<Settings>) => void }) {
  const [themeError, setThemeError] = useState(false);
  function applyTheme(change: Promise<void>) { setThemeError(false); void change.catch(() => setThemeError(true)); }
  const preset = selectedThemePreset(settings);
  const corner = themeCorners(settings);
  const setCorner = (value: number) => onSave({ themeCornerRadii: {
    ...settings.themeCornerRadii,
    [corner.id]: Math.min(corner.max, Math.max(0, Math.round(value))),
  } });
  return (
            <SettingSection variant="grouped" title={lang === "zh" ? "主题预设" : "Theme presets"}>
              <SettingRow
                anchor="surface-style" controlLayout="inline"
                title={lang === "zh" ? "界面风格" : "Surface style"}
                control={<SettingSelect<"flat" | "liquid-glass">
                  value={settings.surfaceStyle || "flat"}
                  ariaLabel={lang === "zh" ? "界面风格" : "Surface style"}
                  onChange={surfaceStyle => onSave({ surfaceStyle })}
                  options={[
                    { value: "flat", label: lang === "zh" ? "扁平化" : "Flat" },
                    { value: "liquid-glass", label: "Liquid Glass" },
                  ]}
                />}
              />
              {preset.options.length > 0 && <SettingRow title={lang === "zh" ? "预设" : "Preset"} controlLayout="inline"
                control={<SettingSelect value={preset.value} options={preset.options} ariaLabel={lang === "zh" ? "主题预设" : "Theme preset"} disabled={busy}
                  onChange={value => applyTheme(extensionService.saveConfig(preset.key, { preset: value }))} />} />}
              <SettingRow anchor="corner-radius" controlLayout="compound" title={lang === "zh" ? "圆角" : "Corner radius"}
                control={<><SettingSlider value={corner.value} min={0} max={corner.max}
                  ariaLabel={lang === "zh" ? "调整界面圆角" : "Adjust corner radius"} onChange={setCorner} />
                  <SettingNumberInput key={corner.id} value={corner.value} min={0} max={corner.max} step={1} suffix="px" commitOnBlur
                    ariaLabel={lang === "zh" ? "界面圆角（像素）" : "Corner radius (pixels)"} onChange={setCorner} /></>} />
              {themeError && <p role="alert">{lang === "zh" ? "没能切换主题，请重试。" : "Could not apply the theme. Try again."}</p>}
            </SettingSection>
  );
}
