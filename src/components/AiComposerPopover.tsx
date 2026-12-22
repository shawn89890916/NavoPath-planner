import React from "react";
import type { Language, Settings } from "../types";
import type { AiMention, AiMentionKind } from "../aiAdaptiveSuggestions";
import {
  UiBookOpenIcon,
  UiCalendarDaysIcon,
  UiCheckIcon,
  UiChevronRightIcon,
  UiFileTextIcon,
  UiFolderIcon,
  UiImageIcon,
  UiKanbanIcon,
  UiKeyIcon,
  UiPaperclipIcon,
  UiPuzzleIcon,
  UiRepeatIcon,
  UiSettingsIcon,
  UiSparklesIcon,
  UiSquareCheckIcon,
  UiTimerIcon,
} from "./UiIcons";

type PluginRowMeta = {
  id: string;
  zh: string;
  en: string;
  descZh: string;
  descEn: string;
  icon: typeof UiPuzzleIcon;
};

const WORKSPACE_PLUGIN_META: PluginRowMeta[] = [
  { id: "class-timetable", zh: "课表", en: "Class Timetable", descZh: "导入课程表并同步到时间轴", descEn: "Import course schedule to timeline", icon: UiCalendarDaysIcon },
  { id: "habits", zh: "习惯", en: "Habits", descZh: "追踪日常习惯与打卡节奏", descEn: "Track daily habits and streaks", icon: UiRepeatIcon },
  { id: "pomodoro", zh: "番茄钟", en: "Pomodoro", descZh: "专注计时与休息节奏", descEn: "Focus timer and breaks", icon: UiTimerIcon },
  { id: "reading", zh: "阅读", en: "Reading", descZh: "管理书单、摘录与阅读任务", descEn: "Manage books and reading logs", icon: UiBookOpenIcon },
  { id: "kanban", zh: "看板", en: "Kanban", descZh: "按状态列管理任务推进", descEn: "Track tasks across status columns", icon: UiKanbanIcon },
];

const KIND_LABEL: Record<AiMentionKind, [string, string]> = {
  task: ["任务", "Task"],
  project: ["项目", "Project"],
  habit: ["习惯", "Habit"],
  note: ["笔记", "Note"],
  plugin: ["插件", "Plugin"],
};

function MentionIcon({ kind }: { kind: AiMentionKind }) {
  if (kind === "task") return <UiSquareCheckIcon size={15} />;
  if (kind === "project") return <UiFolderIcon size={15} />;
  if (kind === "habit") return <UiRepeatIcon size={15} />;
  if (kind === "note") return <UiFileTextIcon size={15} />;
  return <UiPuzzleIcon size={15} />;
}

export default function AiComposerPopover({
  mode,
  query,
  activeIndex,
  lang,
  model,
  safetyLevel,
  filteredMentions,
  plugins,
  onModeChange,
  onOpenSafetyMenu,
  onOpenModelMenu,
  onPickFile,
  onPickImage,
  onSelectMention,
  onOpenMemorySettings,
  onEnablePlugin,
  onClose,
}: {
  mode: "add" | "mention";
  query: string;
  activeIndex: number;
  lang: Language;
  model: string;
  safetyLevel: Settings["aiSafetyLevel"];
  filteredMentions: AiMention[];
  plugins: { id: string; title: string; enabled: boolean }[];
  onModeChange: (mode: "add" | "mention") => void;
  onOpenSafetyMenu: (trigger: HTMLElement) => void;
  onOpenModelMenu: (trigger: HTMLElement) => void;
  onPickFile: () => void;
  onPickImage: () => void;
  onSelectMention: (mention: AiMention) => void;
  onOpenMemorySettings: () => void;
  onEnablePlugin?: (pluginId: string) => void | Promise<unknown>;
  onClose: () => void;
}) {
  const zh = lang === "zh";
  const enabledMap = new Map(plugins.map((item) => [item.id, item.enabled]));
  const accessLabel = safetyLevel === "full"
    ? (zh ? "完全访问" : "Full access")
    : safetyLevel === "ask"
      ? (zh ? "每次询问" : "Ask first")
      : (zh ? "智能批准" : "Approve");
  const modelLabel = model.split("/").pop() || model;

  if (mode === "mention") {
    return (
      <div className="df-ai-codex-popover" role="listbox" aria-label={zh ? "引用工作区对象" : "Mention workspace item"}>
        <div className="df-ai-codex-popover-section">
          <div className="df-ai-codex-popover-head">
            <span>{zh ? (query ? `引用 “${query}”` : "引用任务、项目、习惯或插件") : (query ? `Mention “${query}”` : "Mention task, project, habit, or plugin")}</span>
            <button type="button" className="df-ai-codex-popover-switch" onClick={() => onModeChange("add")}>{zh ? "更多" : "More"}</button>
          </div>
          {filteredMentions.length === 0 ? (
            <div className="df-ai-codex-popover-empty">{zh ? "没有匹配的任务、项目或习惯" : "No matching tasks, projects, or habits"}</div>
          ) : (
            filteredMentions.map((item, index) => (
              <button
                key={`${item.kind}-${item.id}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`df-ai-codex-popover-item${index === activeIndex ? " is-active" : ""}`}
                onClick={() => onSelectMention(item)}
              >
                <MentionIcon kind={item.kind} />
                <span className="df-ai-codex-popover-copy">
                  <strong>{item.title}</strong>
                  {item.detail && <small>{item.detail}</small>}
                </span>
                <span className="df-ai-codex-popover-badge">{KIND_LABEL[item.kind][zh ? 0 : 1]}</span>
              </button>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="df-ai-codex-popover" role="menu" aria-label={zh ? "添加与插件" : "Add and plugins"}>
      <div className="df-ai-codex-popover-section">
        <div className="df-ai-codex-popover-head"><span>{zh ? "添加" : "Add"}</span></div>
        <button type="button" role="menuitem" className="df-ai-codex-popover-item is-active" onClick={onPickFile}>
          <UiPaperclipIcon size={15} />
          <span className="df-ai-codex-popover-copy"><strong>{zh ? "文件和图片" : "Files and documents"}</strong></span>
          <span className="df-ai-codex-popover-badge">Ctrl+U</span>
        </button>
        <button type="button" role="menuitem" className="df-ai-codex-popover-item" onClick={onPickImage}>
          <UiImageIcon size={15} />
          <span className="df-ai-codex-popover-copy"><strong>{zh ? "照片或课表截图" : "Photos or timetable"}</strong></span>
        </button>
        <button type="button" role="menuitem" className="df-ai-codex-popover-item" onClick={() => onModeChange("mention")}>
          <UiSquareCheckIcon size={15} />
          <span className="df-ai-codex-popover-copy"><strong>{zh ? "引用工作区对象" : "Mention task, project, or habit"}</strong><small>{zh ? "输入 @ 快速选择" : "Type @ anytime"}</small></span>
          <span className="df-ai-codex-popover-badge">@</span>
        </button>
        <button type="button" role="menuitem" className="df-ai-codex-popover-item" onClick={() => { onOpenMemorySettings(); onClose(); }}>
          <UiSettingsIcon size={15} />
          <span className="df-ai-codex-popover-copy"><strong>{zh ? "AI 个性化与记忆设置" : "AI personalization & memory"}</strong></span>
        </button>
      </div>

      <div className="df-ai-codex-popover-rule" />

      <div className="df-ai-codex-popover-section">
        <div className="df-ai-codex-popover-head"><span>{zh ? "权限与模型" : "Access & model"}</span></div>
        <button type="button" role="menuitem" aria-haspopup="menu" className="df-ai-codex-popover-item" onClick={(event) => onOpenSafetyMenu(event.currentTarget)}>
          <UiKeyIcon size={15} />
          <span className="df-ai-codex-popover-copy">
            <strong>{zh ? "AI 权限" : "Access level"}</strong>
            <small>{accessLabel}</small>
          </span>
          <UiChevronRightIcon size={14} className="df-ai-codex-popover-badge" />
        </button>
        {model && <button type="button" role="menuitem" aria-haspopup="menu" className="df-ai-codex-popover-item" onClick={(event) => onOpenModelMenu(event.currentTarget)}>
          <UiSparklesIcon size={15} />
          <span className="df-ai-codex-popover-copy">
            <strong>{zh ? "模型" : "Model"}</strong>
            <small>{modelLabel}</small>
          </span>
          <UiChevronRightIcon size={14} className="df-ai-codex-popover-badge" />
        </button>}
      </div>

      <div className="df-ai-codex-popover-rule" />

      <div className="df-ai-codex-popover-section">
        <div className="df-ai-codex-popover-head"><span>{zh ? "插件" : "Plugins"}</span></div>
        {WORKSPACE_PLUGIN_META.map((item) => {
          const enabled = Boolean(enabledMap.get(item.id));
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="df-ai-codex-popover-item"
              onClick={() => {
                if (!enabled && onEnablePlugin) void onEnablePlugin(item.id);
                onSelectMention({ kind: "plugin", id: item.id, title: zh ? item.zh : item.en, detail: zh ? item.descZh : item.descEn });
              }}
            >
              <Icon size={15} />
              <span className="df-ai-codex-popover-copy">
                <strong>{zh ? item.zh : item.en}</strong>
                <small>{zh ? item.descZh : item.descEn}</small>
              </span>
              <span className="df-ai-codex-popover-badge">
                {enabled ? <UiCheckIcon size={12} /> : (zh ? "启用" : "Enable")}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
