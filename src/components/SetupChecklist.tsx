import { useEffect, useMemo, useState } from "react";
import type { SetupChecklistItemId } from "../onboarding";
import type { SettingsTargetInput } from "../settingsNavigationCore";
import type { Language } from "../types";
import { UiCheckIcon, UiChevronDownIcon, UiChevronRightIcon, UiChevronUpIcon } from "./UiIcons";
import { Button, CloseButton, IconButton } from "./UiPrimitives";
import "./SetupChecklist.css";

interface ChecklistItemConfig {
  id: SetupChecklistItemId;
  label: { zh: string; en: string };
  target: SettingsTargetInput;
  autoDone?: boolean;
  liveOnly?: boolean;
}

export interface SetupChecklistProps {
  lang: Language;
  compactLayout: boolean;
  doneIds: SetupChecklistItemId[];
  hasAiConfigured: boolean;
  cloudSignedIn: boolean;
  cloudConfigured: boolean;
  isDesktopRuntime: boolean;
  onMarkDone: (id: SetupChecklistItemId) => void;
  onNavigate: (target: SettingsTargetInput) => void;
  onDismiss: () => void;
}

export function SetupChecklist({
  lang,
  compactLayout,
  doneIds,
  hasAiConfigured,
  cloudSignedIn,
  cloudConfigured,
  isDesktopRuntime,
  onMarkDone,
  onNavigate,
  onDismiss,
}: SetupChecklistProps) {
  const [collapsed, setCollapsed] = useState(compactLayout);
  const zh = lang === "zh";

  const items = useMemo<ChecklistItemConfig[]>(() => {
    const list: ChecklistItemConfig[] = [
      {
        id: "ai",
        label: { zh: "配置 Navo AI（模型或密钥）", en: "Configure Navo AI (model or API key)" },
        target: { category: "plugins", pluginOwner: "official:navo-ai", anchor: "ai-provider" },
        autoDone: hasAiConfigured,
        liveOnly: true,
      },
      {
        id: "integrations",
        label: { zh: "连接日历订阅或 MCP", en: "Connect calendar feed or MCP" },
        target: { category: "integrations", anchor: "calendar-feed" },
      },
    ];
    if (!cloudSignedIn && cloudConfigured) {
      list.push({
        id: "account",
        label: { zh: "登录或注册以开启跨端云同步", en: "Sign in for cloud sync across devices" },
        target: { category: "account-data", anchor: "account" },
        autoDone: cloudSignedIn,
        liveOnly: true,
      });
    }
    if (isDesktopRuntime) {
      list.push({
        id: "desktop-widget",
        label: { zh: "试试桌面小组件或贴边栏", en: "Try Desktop Widget or side dock" },
        target: { category: "plugins", pluginOwner: "official:desktop-widget" },
      });
    }
    list.push({
      id: "plugins",
      label: { zh: "探索更多插件与主题", en: "Explore more plugins & themes" },
      target: { category: "plugins" },
    });
    return list;
  }, [hasAiConfigured, cloudSignedIn, cloudConfigured, isDesktopRuntime]);

  const doneSet = useMemo(() => new Set(doneIds), [doneIds]);
  const isItemDone = (item: ChecklistItemConfig) =>
    item.liveOnly ? Boolean(item.autoDone) : Boolean(item.autoDone || doneSet.has(item.id));
  const completedCount = items.filter(isItemDone).length;
  const allDone = items.length > 0 && completedCount === items.length;

  useEffect(() => {
    if (!allDone) return;
    const timer = globalThis.setTimeout(() => {
      onDismiss();
    }, 1200);
    return () => globalThis.clearTimeout(timer);
  }, [allDone, onDismiss]);

  if (collapsed) {
    return (
      <aside className="df-setup-checklist-pill-wrap" aria-label={zh ? "继续配置清单" : "Setup checklist"}>
        <button
          type="button"
          className="df-setup-checklist-pill"
          onClick={() => setCollapsed(false)}
          aria-expanded={false}
        >
          <span>{zh ? "继续配置" : "Setup"} · {completedCount}/{items.length}</span>
          <UiChevronUpIcon size={14} />
        </button>
        <CloseButton
          className="df-setup-checklist-pill-close"
          label={zh ? "永久关闭配置清单" : "Dismiss setup checklist"}
          onClick={onDismiss}
        />
      </aside>
    );
  }

  return (
    <aside
      className={`df-setup-checklist${compactLayout ? " is-compact" : ""}`}
      aria-label={zh ? "继续配置清单" : "Setup checklist"}
    >
      <header className="df-setup-checklist-head">
        <div className="df-setup-checklist-title">
          <strong>{zh ? "继续配置" : "Finish setup"}</strong>
          <span>{completedCount}/{items.length}</span>
        </div>
        <div className="df-setup-checklist-head-actions">
          <IconButton
            icon={<UiChevronDownIcon size={16} />}
            label={zh ? "收起配置清单" : "Collapse checklist"}
            aria-expanded={true}
            onClick={() => setCollapsed(true)}
          />
          <CloseButton
            label={zh ? "永久关闭配置清单" : "Dismiss setup checklist"}
            onClick={onDismiss}
          />
        </div>
      </header>

      {allDone ? (
        <div className="df-setup-checklist-complete" role="status">
          <p>{zh ? "已完成全部推荐配置。" : "All recommended setup items are complete."}</p>
          <Button variant="text" onClick={onDismiss}>
            {zh ? "收起清单" : "Dismiss"}
          </Button>
        </div>
      ) : (
        <ul className="df-setup-checklist-list">
          {items.map((item) => {
            const done = isItemDone(item);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`df-setup-checklist-item${done ? " is-done" : ""}`}
                  onClick={() => {
                    if (!item.liveOnly) onMarkDone(item.id);
                    onNavigate(item.target);
                  }}
                >
                  <span className="df-setup-checklist-check" aria-hidden="true">
                    {done && <UiCheckIcon size={12} strokeWidth={2.5} />}
                  </span>
                  <span className="df-setup-checklist-label">{item.label[lang]}</span>
                  <UiChevronRightIcon size={14} className="df-setup-checklist-arrow" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
