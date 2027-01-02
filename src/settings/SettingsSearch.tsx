import { useId, useState } from "react";
import { renderHighlightedTitle } from "../components/searchHighlight";
import { EmptyState } from "../components/EmptyState";
import { SettingActionButton, SettingDisclosure, SettingRow, SettingSection, SettingTextInput } from "../components/SettingsControls";
import { UiHistoryIcon, UiRefreshIcon } from "../components/UiIcons";
import { Button, IconButton } from "../components/UiPrimitives";
import { searchPluginSettings } from "../pluginSettingsNavigation";
import { searchSettings, settingsSearchPath, visibleSettingsCategories, type SettingsTarget } from "../settingsNavigation";
import {
  SETTINGS_REGISTRY,
  getModifiedPreferences,
  preferenceDefaultLabel,
  registeredPreferenceValue,
  resetRegisteredPreferences,
} from "../settingsRegistry";
import type { Language, Settings } from "../types";

export function useSettingsSearch({
  lang,
  navigationQuery,
  setNavigationQuery,
  modifiedOnly,
  setModifiedOnly,
  navigationResults,
  matchingPluginPages,
  modifiedPreferences,
  categories,
  settings,
  onSave,
  navigateSettings,
  setBatch,
}: {
  lang: Language;
  navigationQuery: string;
  setNavigationQuery: (value: string) => void;
  modifiedOnly: boolean;
  setModifiedOnly: React.Dispatch<React.SetStateAction<boolean>>;
  navigationResults: ReturnType<typeof searchSettings>;
  matchingPluginPages: ReturnType<typeof searchPluginSettings>;
  modifiedPreferences: ReturnType<typeof getModifiedPreferences>;
  categories: ReturnType<typeof visibleSettingsCategories>;
  settings: Settings;
  onSave: (patch: Partial<Settings>) => void;
  navigateSettings: (target: SettingsTarget) => void;
  setBatch: (entries: typeof SETTINGS_REGISTRY) => void;
}) {
  const [highlight, setHighlight] = useState(-1);
  const resultTargets = [...navigationResults, ...matchingPluginPages];
  const resultId = useId();
  const modifiedTitle = lang === "zh" ? "已修改的设置" : "Modified settings";
  const modifiedLink = (
    <button
      type="button"
      className={`ui-choice-item df-settings-modified${modifiedOnly ? " active" : ""}`}
      aria-current={modifiedOnly ? "page" : undefined}
      onClick={() => {
        setNavigationQuery("");
        setModifiedOnly((value) => !value);
        setHighlight(-1);
      }}
    >
      <UiHistoryIcon size={16} />
      {modifiedTitle}
      <span>{modifiedPreferences.length}</span>
    </button>
  );
  const liveSearch = Boolean(navigationQuery.trim()) && !modifiedOnly;
  const searchBar = (
    <div
      className="df-settings-search-bar"
      data-shortcut-tip={lang === "zh" ? "搜索设置" : "Search settings"}
      data-shortcut-keys="/"
      data-shortcut-badge-side="corner-tr"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || !resultTargets.length) return;
        if (event.key === "Enter") {
          if (liveSearch && highlight < 0) {
            const firstInteractive = event.currentTarget
              .closest(".df-settings-surface")
              ?.querySelector<HTMLElement>(
                '.df-settings-search-live button:not(:disabled), .df-settings-search-live input:not(:disabled), .df-settings-search-live select:not(:disabled), .df-settings-search-live textarea:not(:disabled), .df-settings-search-live a[href], .df-settings-search-live [tabindex="0"]',
              );
            if (firstInteractive) {
              event.preventDefault();
              firstInteractive.focus();
              return;
            }
          }
          event.preventDefault();
          navigateSettings((resultTargets[highlight] ?? resultTargets[0]).target);
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          if (liveSearch && !document.getElementById(resultId + 0)) return;
          event.preventDefault();
          const count = resultTargets.length;
          const next = event.key === "ArrowDown" ? (highlight + 1) % count : (highlight <= 0 ? count : highlight) - 1;
          setHighlight(next);
          document.getElementById(resultId + next)?.scrollIntoView({ block: "nearest" });
        }
      }}
    >
      <SettingTextInput
        value={navigationQuery}
        placeholder={lang === "zh" ? "搜索设置…" : "Search settings…"}
        ariaLabel={lang === "zh" ? "搜索设置" : "Search settings"}
        onChange={(value) => {
          setNavigationQuery(value);
          setHighlight(-1);
        }}
        activeDescendant={highlight < 0 ? undefined : resultId + highlight}
      />
    </div>
  );
  const searchResults = (
    <div className="df-settings-search-results">
      {(modifiedOnly || navigationResults.length > 0 || matchingPluginPages.length > 0) && (
        <SettingSection>
          {navigationResults.map((result, index) => {
            const pref = SETTINGS_REGISTRY.find((item) => item.search.id === result.id);
            const changed = modifiedPreferences.some((item) => item.search.id === result.id);
            const label = lang === "zh" ? result.labelZh : result.labelEn;
            return (
              <SettingRow
                key={result.id}
                title={
                  <Button
                    variant="text"
                    id={resultId + index}
                    data-highlight={highlight === index}
                    className="df-settings-result-link"
                    onClick={() => navigateSettings(result.target)}
                  >
                    {renderHighlightedTitle(label, navigationQuery, false)}
                  </Button>
                }
                description={settingsSearchPath(result, lang).split(" › ").slice(0, -1).join(" › ")}
                control={
                  <>
                    {pref && (
                      <span className="df-settings-search-value">
                        {registeredPreferenceValue(pref, settings, lang)}
                        {modifiedOnly && <> → {preferenceDefaultLabel(pref, settings, lang)}</>}
                      </span>
                    )}
                    {pref && changed && (
                      <IconButton
                        icon={<UiRefreshIcon size={15} />}
                        label={lang === "zh" ? "恢复 " + label : "Reset " + label}
                        onClick={() => onSave(resetRegisteredPreferences([pref]))}
                      />
                    )}
                  </>
                }
              />
            );
          })}
          {matchingPluginPages.map((page, index) => (
            <SettingRow
              key={page.id}
              title={
                <Button
                  variant="text"
                  id={resultId + (index + navigationResults.length)}
                  data-highlight={highlight === index + navigationResults.length}
                  className="df-settings-result-link"
                  onClick={() => navigateSettings(page.target)}
                >
                  {renderHighlightedTitle(page.title, navigationQuery, false)}
                </Button>
              }
              description={page.ownerTitle}
            />
          ))}
        </SettingSection>
      )}
      {!navigationResults.length && !matchingPluginPages.length && (
        <EmptyState compact title={lang === "zh" ? "没有匹配的设置" : "No matching settings"} />
      )}
      {modifiedOnly && navigationResults.length > 0 && (
        <SettingDisclosure title={lang === "zh" ? "批量恢复" : "Reset multiple preferences"}>
          {categories.map((category) => {
            const entries = modifiedPreferences.filter(
              (pref) => pref.search.target.category === category.id && navigationResults.some((result) => result.id === pref.search.id),
            );
            if (!entries.length) return null;
            return (
              <SettingRow
                key={category.id}
                title={lang === "zh" ? category.labelZh : category.labelEn}
                control={
                  <SettingActionButton
                    onClick={() => {
                      setBatch(entries);
                    }}
                  >
                    {lang === "zh" ? "恢复默认" : "Reset"}
                  </SettingActionButton>
                }
              />
            );
          })}
        </SettingDisclosure>
      )}
    </div>
  );
  return { modifiedTitle, modifiedLink, searchBar, searchResults, setHighlight };
}
