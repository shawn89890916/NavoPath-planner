import { useEffect, useRef, useState } from "react";
import { ProductIcon, themeVars } from "../WorkspacePresentation";
import type { Language, Settings, Task, ThemePreference } from "../types";
import { applyDocumentTheme, getThemePreference, resolveEffectiveTheme, subscribeSystemTheme, systemIsDark } from "../utils/theme";
import { SettingSegments } from "./SettingsControls";
import {
  UiBookOpenIcon,
  UiCalendarDaysIcon,
  UiCheckIcon,
  UiChevronDownIcon,
  UiMonitorIcon,
  UiCloudSunIcon,
  UiKanbanIcon,
  UiLayoutGridIcon,
  UiLayoutTemplateIcon,
  UiListIcon,
  UiMatrixIcon,
  UiMetricsIcon,
  UiRepeatIcon,
  UiSparklesIcon,
  UiTargetIcon,
  UiTimerIcon,
  UiWorkflowIcon,
  UiZapIcon,
} from "./UiIcons";

import { Button } from "./UiPrimitives";
import { applyWorkspaceSetupExtensions, buildSetupSettingsPatch, buildStarterTasks,
  officialModules, communityModules } from "./workspaceSetupPresets";
import "./WorkspaceSetup.css";

const SETUP_MODULE_ICONS: Record<string, typeof UiKanbanIcon> = {
  kanban: UiKanbanIcon,
  matrix: UiMatrixIcon,
  list: UiListIcon,
  "daily-overview": UiLayoutGridIcon,
  pomodoro: UiTimerIcon,
  habits: UiRepeatIcon,
  "class-timetable": UiCalendarDaysIcon,
  reading: UiBookOpenIcon,
  "schedule-templates": UiLayoutTemplateIcon,
  metrics: UiMetricsIcon,
  weather: UiCloudSunIcon,
  "quick-capture": UiZapIcon,
  "navo-ai": UiSparklesIcon,
  "desktop-widget": UiMonitorIcon,
  engagement: UiTargetIcon,
  "cloud-drive-sync": UiRepeatIcon,
  "super-productivity-sync": UiWorkflowIcon,
};

export interface WorkspaceSetupCompletion {
  settingsPatch: Partial<Settings>;
  starterTasks: Task[];
  applyExtensions: () => Promise<{ failedIds: string[] }>;
}

export interface WorkspaceSetupProps {
  settings: Settings;
  lang: Language;
  today: string;
  hasExistingTasks: boolean;
  isDesktopRuntime: boolean;
  cloudSignedIn: boolean;
  cloudConfigured: boolean;
  email?: string;
  authForm?: React.ReactNode;
  pending?: React.MutableRefObject<WorkspaceSetupCompletion | null>;
  onComplete: (result: WorkspaceSetupCompletion) => Promise<void> | void;
  onSkip: () => void;
}


const names: Record<string, [string, string]> = {
  habits: ["习惯", "Habits"], pomodoro: ["番茄钟", "Pomodoro"], metrics: ["统计", "Metrics"],
  "navo-ai": ["Navo AI", "Navo AI"], "desktop-widget": ["桌面小组件", "Desktop widget"],
  kanban: ["看板", "Kanban"], matrix: ["四象限", "Matrix"], list: ["紧凑列表", "Compact list"],
  "daily-overview": ["每日概览", "Daily overview"], "class-timetable": ["课表", "Timetable"],
  reading: ["阅读", "Reading"], "schedule-templates": ["排程模板", "Schedule templates"],
  weather: ["天气", "Weather"], "quick-capture": ["快速记录", "Quick capture"],
  engagement: ["投入度", "Engagement"], "cloud-drive-sync": ["云盘同步", "Cloud drive sync"],
  "super-productivity-sync": ["Super Productivity 同步", "Super Productivity sync"],
};

export function WorkspaceSetup(props: WorkspaceSetupProps) {
  const { settings, isDesktopRuntime, pending, cloudSignedIn, cloudConfigured, onComplete } = props;
  const official = isDesktopRuntime ? [...officialModules, "desktop-widget"] : officialModules;
  const [step, setStep] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [login, setLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState(settings.language || props.lang);
  const [appearance, setAppearance] = useState<ThemePreference>(getThemePreference(settings));
  const [dark, setDark] = useState(systemIsDark);
  const [selected, setSelected] = useState(() => new Set(official));
  const zh = language === "zh";
  const labels = zh ? ["基础", "插件", "登录"] : ["Basics", "Plugins", "Sign in"];
  const theme = resolveEffectiveTheme({ baseMode: appearance }, dark);
  const saved = useRef(settings);
  saved.current = settings;
  useEffect(() => subscribeSystemTheme(setDark), []);
  useEffect(() => applyDocumentTheme(theme, appearance, { persist: false }), [theme, appearance]);
  useEffect(() => () => {
    applyDocumentTheme(resolveEffectiveTheme(saved.current, systemIsDark()), getThemePreference(saved.current), { persist: false });
  }, []);
  useEffect(() => {
    if (!cloudSignedIn || !pending?.current) return;
    const result = pending.current;
    pending.current = null;
    setBusy(true);
    void Promise.resolve(onComplete(result)).finally(() => setBusy(false));
  }, [cloudSignedIn, pending, onComplete]);

  function completion(): WorkspaceSetupCompletion {
    const customWeek = settings.weekStartsOn !== (settings.language === "zh" ? 1 : 0);
    return {
      settingsPatch: buildSetupSettingsPatch({
        language, appearance,
        weekStartsOn: customWeek ? settings.weekStartsOn : zh ? 1 : 0, selectedModules: selected, isDesktopRuntime,
      }),
      starterTasks: props.hasExistingTasks ? [] : buildStarterTasks(language, props.today),
      applyExtensions: () => applyWorkspaceSetupExtensions({ selectedModules: selected, isDesktopRuntime }),
    };
  }
  async function finish() {
    if (pending) pending.current = null;
    setBusy(true);
    try { await onComplete(completion()); } finally { setBusy(false); }
  }
  function plugins(ids: string[]) {
    return <div className="df-setup-plugins">{ids.map(id => {
      const Icon = SETUP_MODULE_ICONS[id];
      return <Button key={id} aria-pressed={selected.has(id)} onClick={() => {
        const next = new Set(selected);
        if (next.has(id)) next.delete(id); else next.add(id);
        setSelected(next);
      }}><Icon />{names[id][zh ? 0 : 1]}{selected.has(id) && <UiCheckIcon />}</Button>;
    })}</div>;
  }
  const canLogin = !cloudSignedIn && cloudConfigured;
  const desktopTitlebar = typeof window !== "undefined" && (window.desktopApi?.desktopChrome === "win" || window.desktopApi?.desktopChrome === "mac")
    ? window.desktopApi.desktopChrome
    : undefined;
  return <main className={`df-app mode-execute df-workspace-setup theme-${theme} type-${settings.typographyStyle}`}
    data-desktop-titlebar={desktopTitlebar}
    data-theme={theme} lang={language} style={themeVars({ ...settings, theme }, "execute", theme)}>
    <header className="df-workspace-setup-header">
      <div className="df-workspace-setup-brand"><ProductIcon compact />NavoPath</div>
      <nav>{labels.map((label, index) => <span key={label} aria-current={index === step ? "step" : undefined}>{index + 1} {label}</span>)}</nav>
      <Button variant="text" disabled={busy} onClick={() => { if (pending) pending.current = null; props.onSkip(); }}>{zh ? "跳过" : "Skip"}</Button>
    </header>
    <div className="df-setup-body">
      <section key={step}>
        <h1>{(zh ? ["基础偏好", "官方插件", "登录账号"] : ["Basics", "Official plugins", "Sign in"])[step]}</h1>
        {step === 0 && <>
          <h2>{zh ? "语言" : "Language"}</h2>
          <SettingSegments<Language> ariaLabel={zh ? "语言" : "Language"} value={language} onChange={setLanguage}
            options={[{ value: "zh", label: "中文" }, { value: "en", label: "English" }]} />
          <h2>{zh ? "外观" : "Appearance"}</h2>
          <div className="df-setup-row">{(["light", "dark", "system"] as const).map((mode, i) =>
            <Button key={mode} aria-pressed={appearance === mode} onClick={() => setAppearance(mode)}>
              <span data-paper={mode}>{appearance === mode && <UiCheckIcon />}</span>{(zh ? ["浅色", "深色", "跟随系统"] : ["Light", "Dark", "System"])[i]}
            </Button>)}</div>
        </>}
        {step === 1 && <>{plugins(official)}
          <Button className="df-setup-explore" variant="text" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {zh ? "看看社区的插件" : "Explore community plugins"}<UiChevronDownIcon /></Button>
          {expanded && plugins(communityModules)}
        </>}
        {step === 2 && <>
          {cloudSignedIn && <strong>{props.email}</strong>}
          <p><UiMonitorIcon />{zh ? "多设备云同步" : "Multi-device sync"}</p>
          <p><UiRepeatIcon />{zh ? "云端自动备份" : "Cloud backup"}</p>
          <p><UiSparklesIcon />{zh ? "免费 Navo AI 额度与 MCP 连接" : "Free Navo AI quota & MCP"}</p>
          {canLogin && login && props.authForm}
        </>}
        <footer>
          {step > 0 && <Button variant="text" disabled={busy} onClick={() => {
            if (pending) pending.current = null;
            setLogin(false); setStep(step - 1);
          }}>{zh ? "上一步" : "Back"}</Button>}
          {step < 2 ? <Button variant="primary" disabled={busy} onClick={() => setStep(step + 1)}>{zh ? "下一步" : "Next"}</Button>
            : canLogin ? <>
              <Button variant="text" disabled={busy} onClick={finish}>{zh ? "暂不登录，直接开始" : "Continue locally"}</Button>
              {!login && <Button variant="primary" onClick={() => {
                if (pending) pending.current = completion();
                setLogin(true);
              }}>{zh ? "登录 / 注册" : "Sign in / Register"}</Button>}
            </> : <Button variant="primary" disabled={busy} onClick={finish}>{zh ? "进入工作区" : "Enter workspace"}</Button>}
        </footer>
      </section>
    </div>
  </main>;
}
