import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { Language } from "../types";
import { IconButton } from "../components/UiPrimitives";
import { extensionService } from "./service";
import { UiZapIcon, UiPencilIcon, UiMetricsIcon, UiHistoryIcon, UiListChecksIcon, UiCalendarCheckIcon, UiBellIcon, UiSearchIcon, UiSettingsIcon, UiMoreIcon, UiTimerIcon } from "../components/UiIcons";
import type { CatalogEntry, ExtensionContribution, InstalledExtension, PluginLauncherStatus } from "./types";
import { getAppHeaderPlugins, getCompactPluginGroups } from "./compactDock";
import { useUnifiedDrag } from "../useUnifiedDrag";
import { weatherGlyphs } from "./weatherGlyphs";
import { useIconOverride } from "../icons/iconPackStore";
import { NavoSvgIcon } from "../icons/NavoSvgIcon";
import { useMenuBindings } from "../components/WorkspaceMenus";
import type { ContextMenuItem } from "../components/ContextMenu";
import "./ExtensionSurfaces.css";

export function useLauncherMenu(lang: Language, onSettings: (owner: string) => void, onError: (message: string) => void) {
  const menus = useMenuBindings();
  return (owner: string, extra: ContextMenuItem[] = []) => menus?.bind(() => {
    const commands: ContextMenuItem[] = extensionService.getLauncherCommands(owner).map(({ name, run }) => ({
      type: "action", label: name, icon: UiZapIcon,
      action: () => { void run().catch(() => onError(lang === "zh" ? "插件操作未完成" : "Plugin action failed")); },
    }));
    return [
      { type: "action", label: lang === "zh" ? "设置" : "Settings", icon: UiSettingsIcon, action: () => onSettings(owner) },
      ...(extra.length || commands.length ? [{ type: "separator" } as const, ...extra, ...commands] : []),
    ];
  }, undefined, { focusable: false });
}

function WeatherGlyphIcon({ weather, size }: { weather: keyof typeof weatherGlyphs; size: number }) {
  const iconId = `weather.${weather}`;
  const override = useIconOverride(iconId);
  return <NavoSvgIcon iconId={iconId} size={size} primitives={override} path={override ? undefined : weatherGlyphs[weather]} />;
}

export function PluginLauncherIcon({ item, catalog, size, status }: { item: InstalledExtension; catalog: CatalogEntry[]; size: number; status?: PluginLauncherStatus }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const iconUrl = extensionService.getPluginIcon(item.key) || catalog.find((entry) => entry.sourceId === item.sourceId && entry.manifest.id === item.manifest.id)?.iconUrl;
  const weather = status?.weather ?? (item.manifest.id === "weather" ? "unknown" : undefined);
  if (weather && Object.hasOwn(weatherGlyphs, weather)) return <WeatherGlyphIcon weather={weather} size={size} />;
  if (iconUrl && iconUrl !== failedUrl) return <img src={iconUrl} alt="" draggable={false} onError={() => setFailedUrl(iconUrl)} />;
  const Icon = item.manifest.id === "metrics" ? UiMetricsIcon : item.manifest.id === "pomodoro" ? UiTimerIcon : item.manifest.id === "quick-capture" ? UiPencilIcon : item.manifest.id === "daily-overview" ? UiListChecksIcon : ["class-timetable", "schedule-templates"].includes(item.manifest.id) ? UiCalendarCheckIcon : UiZapIcon;
  return <Icon size={size} />;
}

export function CompactPluginDock({ lang, chat, activePanel, activeOwner, onNotifications, onSearch, onSettings, onHistory, onOpenPage, onPluginSettings, notificationCount = 0 }: { lang: Language; chat: ReactNode; activePanel?: string; activeOwner?: string; onNotifications: () => void; onSearch: () => void; onSettings: () => void; onHistory?: () => void; onOpenPage: (page: ExtensionContribution) => void; onPluginSettings: (owner: string) => void; notificationCount?: number }) {
  const snapshot = useSyncExternalStore(extensionService.subscribe, extensionService.getSnapshot);
  const [moreOpen, setMoreOpen] = useState(false);
  const [dropZone, setDropZone] = useState<"bottom" | "more">();
  const [error, setError] = useState("");
  const dockRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const launcherMenu = useLauncherMenu(lang, owner => { setMoreOpen(false); onPluginSettings(owner); }, setError);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const suppressClick = useRef(false);
  const drag = useUnifiedDrag();
  const toolbar = getAppHeaderPlugins(snapshot);
  const { dock, more } = snapshot.safeMode ? { dock: [], more: [] } : getCompactPluginGroups(snapshot.preferences, toolbar.owners);
  const moreSelected = activePanel ? activePanel !== "ai" && !dock.some((item) => item.key === activeOwner) : moreOpen;
  const zh = lang === "zh";
  const moreLabel = zh ? "更多" : "More";
  useEffect(() => { setMoreOpen(false); }, [activePanel, activeOwner]);

  function reportError(caught: unknown) {
    setError(caught instanceof Error ? caught.message : String(caught));
  }

  useEffect(() => {
    if (!moreOpen) return;
    const frame = requestAnimationFrame(() => {
      moreRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    });
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setMoreOpen(false);
      moreButtonRef.current?.focus();
    };
    window.addEventListener("keydown", close, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", close, true);
    };
  }, [moreOpen]);

  function handleMoreMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(current + 1) % items.length].focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(current - 1 + items.length) % items.length].focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1].focus();
    }
  }

  function activate(key: string) {
    setMoreOpen(false);
    const page = toolbar.pages.get(key);
    if (page) onOpenPage(page);
  }

  function beginDrag(event: PointerEvent<HTMLElement>, key: string, fromMore: boolean) {
    suppressClick.current = false;
    if (!event.isPrimary || snapshot.busy) return;
    const destination = fromMore ? "bottom" : "more";
    const targetAt = ({ x, y }: { x: number; y: number }) => {
      const target = document.elementFromPoint(x, y);
      const targetZone = fromMore ? dockRef.current?.contains(target) : moreRef.current?.contains(target) || moreButtonRef.current?.contains(target);
      return targetZone ? target : null;
    };
    drag.beginDrag(event, {
      taskId: key,
      requireHoldMs: 180,
      onActivate: () => { suppressClick.current = true; setError(""); },
      onMove: (pointer) => setDropZone(targetAt(pointer) ? destination : undefined),
      onCancel: () => setDropZone(undefined),
      onDrop: (pointer) => {
        setDropZone(undefined);
        const target = targetAt(pointer);
        if (!target) return;
        const replaceKey = fromMore ? target.closest<HTMLElement>("[data-compact-plugin]")?.dataset.compactPlugin : undefined;
        void extensionService.setCompactPlacement(key, destination, replaceKey).catch(reportError);
      },
    });
  }

  function pluginButton(item: InstalledExtension, inMenu: boolean) {
    const className = inMenu ? "df-mobile-menu-item" : "df-mobile-dock-action df-mobile-plugin-action";
    const selected = activeOwner === item.key;
    const status = snapshot.launcherStatus[item.key];
    const pageName = toolbar.pages.get(item.key)?.name || item.manifest.name;
    const label = status?.label || pageName;
    return <button
      key={item.key}
      type="button"
      className={className}
      role={inMenu ? "menuitem" : undefined}
      aria-label={label}
      title={label}
      data-running={status?.active || undefined}
      aria-busy={snapshot.busy || undefined}
      aria-pressed={!inMenu ? selected : undefined}
      data-compact-plugin={item.key}
      {...launcherMenu(item.key)}
      onPointerDown={(event) => beginDrag(event, item.key, inMenu)}
      onClick={(event) => {
        if (!suppressClick.current || event.detail === 0) activate(item.key);
        suppressClick.current = false;
      }}
    >
      <PluginLauncherIcon item={item} catalog={snapshot.catalog} size={inMenu ? 20 : 19} status={status} />
      {inMenu && <span>{pageName}</span>}
    </button>;
  }

  return <div className="df-mobile-dock-slots" style={{ "--df-compact-dock-columns": Math.max(4, dock.length) + 2 } as CSSProperties}>
    {chat}
    <div ref={dockRef} className="df-mobile-plugin-dock-center" data-drop-active={dropZone === "bottom" || undefined}>
      <div className="df-mobile-plugin-actions">{dock.map((item) => pluginButton(item, false))}</div>
    </div>
    <div className="df-mobile-more-wrap">
      <IconButton
        ref={moreButtonRef}
        className="df-mobile-dock-action df-mobile-more-button"
        label={notificationCount ? `${moreLabel}${zh ? `，${notificationCount} 条未读通知` : `, ${notificationCount} unread notifications`}` : moreLabel}
        icon={<><UiMoreIcon />{notificationCount > 0 && <span className="df-proactive-notification-count">{notificationCount > 99 ? "99+" : notificationCount}</span>}</>}
        aria-expanded={moreOpen}
        aria-haspopup="menu"
        data-dock-selected={moreSelected || undefined}
        data-drop-active={dropZone === "more" || undefined}
        onClick={() => setMoreOpen(!moreOpen)}
      />
      {moreOpen && <>
        <div className="df-mobile-menu-scrim" aria-hidden="true" onClick={() => setMoreOpen(false)} />
        <div ref={moreRef} className="df-mobile-more-menu" role="menu" aria-label={moreLabel} data-drop-active={dropZone === "more" || undefined} onKeyDown={handleMoreMenuKeyDown}>
          <button type="button" className="df-mobile-menu-item" role="menuitem" onClick={() => { setMoreOpen(false); onNotifications(); }}><UiBellIcon size={18} /><span>{zh ? "通知" : "Notifications"}{notificationCount > 0 ? ` · ${notificationCount}` : ""}</span></button>
          <button type="button" className="df-mobile-menu-item" role="menuitem" onClick={() => { setMoreOpen(false); onSearch(); }}><UiSearchIcon size={18} /><span>{zh ? "搜索" : "Search"}</span></button>
          {onHistory && <button type="button" className="df-mobile-menu-item" role="menuitem" onClick={() => { setMoreOpen(false); onHistory(); }}><UiHistoryIcon size={18} /><span>{zh ? "活动历史" : "Activity history"}</span></button>}
          {more.length > 0 && <div className="df-mobile-menu-plugins" role="group" aria-label={zh ? "插件" : "Plugins"}>
            {more.map((item) => pluginButton(item, true))}
          </div>}
          <button type="button" className="df-mobile-menu-item" role="menuitem" onClick={() => { setMoreOpen(false); onSettings(); }}><UiSettingsIcon size={18} /><span>{zh ? "设置" : "Settings"}</span></button>
        </div>
      </>}
    </div>
    {error && <span className="df-mobile-plugin-error" role="alert">{error}</span>}
    {drag.overlay}
  </div>;
}
