import { Fragment } from "react";
import { SettingSegments, SettingSelect } from "../components/SettingsControls";
import {
  UiAppWindowIcon,
  UiBellIcon,
  UiCableIcon,
  UiCircleUserRoundIcon,
  UiLanguagesIcon,
  UiMonitorIcon,
  UiMoonIcon,
  UiPaletteIcon,
  UiPuzzleIcon,
  UiSettingsIcon,
  UiSparklesIcon,
  UiSunIcon,
  UiSunMoonIcon,
  UiSwatchBookIcon,
  UiWorkflowIcon,
} from "../components/UiIcons";
import { t } from "../i18n";
import { visibleSettingsCategories, type SettingsCategory, type SettingsTarget } from "../settingsNavigation";
import type { Language, Settings } from "../types";
import { buildThemePreferencePatch, getThemePreference } from "../utils/theme";

export function SettingsCategoryIcon({ category }: { category: SettingsCategory }) {
  const Icon = {
    appearance: UiPaletteIcon,
    workflow: UiWorkflowIcon,
    "account-data": UiCircleUserRoundIcon,
    ai: UiSparklesIcon,
    widget: UiAppWindowIcon,
    integrations: UiCableIcon,
    plugins: UiPuzzleIcon,
    general: UiSettingsIcon,
    advanced: UiSettingsIcon,
  }[category];
  return <Icon size={18} strokeWidth={1.8} />;
}
const ACCENT_COLOR_NAMES: Record<string, [string, string]> = {
  "#D7816A": ["珊瑚", "Coral"],
  "#584D3D": ["棕褐", "Brown"],
  "#7EA172": ["鼠尾草", "Green"],
  "#0F0326": ["紫色", "Purple"],
  "#BE185D": ["粉色", "Pink"],
  "#EC4899": ["粉色", "Pink"],
  "#D97706": ["橙色", "Orange"],
  "#F59E0B": ["黄色", "Yellow"],
  "#2563EB": ["蓝色", "Blue"],
  "#3B82F6": ["蓝色", "Blue"],
  "#27231E": ["黑色", "Black"],
  "#EEE9DF": ["白色", "White"],
};

export function SettingsHome({
  profileHero,
  searchBar,
  modifiedLink,
  searchResults,
  searchActive,
  onOpenNotifications,
  openNotifications,
  settings,
  lang,
  onSave,
  selectedAccent,
  accentOptions,
  saveAccent,
  defaultAccentLabel,
  categories,
  navigateSettings,
  pluginNavRows,
}: {
  profileHero: React.ReactNode;
  searchBar: React.ReactNode;
  modifiedLink: React.ReactNode;
  searchResults: React.ReactNode;
  searchActive: boolean;
  onOpenNotifications?: () => void;
  openNotifications: () => void;
  settings: Settings;
  lang: Language;
  onSave: (patch: Partial<Settings>) => void;
  selectedAccent: string;
  accentOptions: string[];
  saveAccent: (color: string) => void;
  defaultAccentLabel: string;
  categories: ReturnType<typeof visibleSettingsCategories>;
  navigateSettings: (target: SettingsTarget) => void;
  pluginNavRows: (home: boolean) => React.ReactNode;
}) {
  return (
    <div className="df-settings-home">
      {profileHero}
      <div className="df-settings-home-search">
        {searchBar}
        <div className="ui-choice-list df-settings-home-plugin-nav">{modifiedLink}</div>
      </div>
      {searchActive ? (
        searchResults
      ) : (
        <>
          {onOpenNotifications && (
            <section className="df-settings-home-card df-settings-home-notification-card">
              <button type="button" className="df-settings-home-entry" onClick={openNotifications}>
                <span className="df-settings-home-entry-icon">
                  <UiBellIcon size={19} strokeWidth={1.8} />
                </span>
                <span className="df-settings-home-entry-copy">
                  <strong>{lang === "zh" ? "通知" : "Notifications"}</strong>
                </span>
                <span className="df-settings-home-entry-chevron" aria-hidden="true">
                  ›
                </span>
              </button>
            </section>
          )}
          <section className="df-settings-home-group" aria-labelledby="df-settings-quick-title">
            <header className="df-settings-home-heading">
              <h3 id="df-settings-quick-title">{lang === "zh" ? "快速设置" : "Quick settings"}</h3>
            </header>
            <div className="df-settings-home-card df-settings-home-quick-card">
              <div className="df-settings-home-quick-row">
                <div className="df-settings-home-quick-label">
                  <UiSunMoonIcon size={19} strokeWidth={1.8} />
                  <span>{lang === "zh" ? "界面模式" : "Appearance"}</span>
                </div>
                <SettingSegments<"light" | "dark" | "system">
                  value={getThemePreference(settings)}
                  ariaLabel={lang === "zh" ? "界面模式" : "Appearance"}
                  onChange={(value) => onSave(buildThemePreferencePatch(value))}
                  options={[
                    { value: "light", label: t(lang, "settings.light"), icon: <UiSunIcon size={14} /> },
                    { value: "dark", label: t(lang, "settings.dark"), icon: <UiMoonIcon size={14} /> },
                    { value: "system", label: lang === "zh" ? "跟随系统" : "System", icon: <UiMonitorIcon size={14} /> },
                  ]}
                />
              </div>
              <div className="df-settings-home-quick-row df-settings-home-quick-row--accent">
                <div className="df-settings-home-quick-label">
                  <UiSwatchBookIcon size={19} strokeWidth={1.8} />
                  <span>{lang === "zh" ? "强调色" : "Accent color"}</span>
                </div>
                <div className="df-settings-accent-native">
                  <span className="df-settings-accent-dot" aria-hidden="true" />
                  <SettingSelect<string>
                    value={selectedAccent.toUpperCase()}
                    ariaLabel={lang === "zh" ? "强调色" : "Accent color"}
                    onChange={saveAccent}
                    options={accentOptions.map((color) => ({
                      value: color,
                      label: !color ? defaultAccentLabel : ACCENT_COLOR_NAMES[color]?.[lang === "zh" ? 0 : 1] || color,
                    }))}
                  />
                </div>
              </div>
              <div className="df-settings-home-quick-row">
                <div className="df-settings-home-quick-label">
                  <UiLanguagesIcon size={19} strokeWidth={1.8} />
                  <span>{lang === "zh" ? "语言" : "Language"}</span>
                </div>
                <SettingSegments<Language>
                  value={settings.language || lang}
                  ariaLabel={lang === "zh" ? "语言" : "Language"}
                  onChange={(value) => onSave({ language: value })}
                  options={[
                    { value: "zh", label: "中文" },
                    { value: "en", label: "English" },
                  ]}
                />
              </div>
            </div>
          </section>
          <section className="df-settings-home-group" aria-labelledby="df-settings-sections-title">
            <header className="df-settings-home-heading">
              <h3 id="df-settings-sections-title">{lang === "zh" ? "设置" : "Settings"}</h3>
            </header>
            <div className="df-settings-home-card df-settings-home-detail-card">
              {categories.map((category) => (
                <Fragment key={category.id}>
                    <button
                  type="button"
                  className="df-settings-home-entry"
                                    onClick={() => navigateSettings({ category: category.id })}
                >
                  <span className="df-settings-home-entry-icon">
                    <SettingsCategoryIcon category={category.id} />
                  </span>
                  <span className="df-settings-home-entry-copy">
                    <strong>{lang === "zh" ? category.labelZh : category.labelEn}</strong>
                  </span>
                  <span className="df-settings-home-entry-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              {category.id === "workflow" && (<button
                  type="button"
                  className="df-settings-home-entry"

                  onClick={() => navigateSettings({ category: "plugins", pluginOwner: "official:navo-ai" })}
                >
                  <span className="df-settings-home-entry-icon">
                    <UiSparklesIcon />
                  </span>
                  <span className="df-settings-home-entry-copy">
                    <strong>NavoAI</strong>
                  </span>
                  <span className="df-settings-home-entry-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>)}
                  </Fragment>
                ))}
            </div>
          </section>
          <nav className="df-settings-home-plugin-nav ui-choice-list" aria-label={lang === "zh" ? "插件设置" : "Plugin settings"}>
            {pluginNavRows(true)}
          </nav>
        </>
      )}
    </div>
  );
}
