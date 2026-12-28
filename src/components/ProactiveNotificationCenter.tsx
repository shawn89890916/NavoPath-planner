import { GentleReminderList, type GentleContext } from "./GentleReminderList";
import { EmptyState } from "./EmptyState";
import { noticeHistory } from "../noticeHistory";
import { useEffect, useRef, useState } from "react";
import { useMotionPresence } from "../useMotionPresence";
import { useModalFocus } from "../useModalFocus";
import type { Language, PlannerData } from "../types";
import { recordGapActivity, type ProactiveNotification } from "../proactiveAssistant";
import { Button, CloseButton } from "./UiPrimitives";
import "./ProactiveNotificationCenter.css";

export function ProactiveNotificationCenter({
  data,
  lang,
  gentle,
  noticeOwner, announcements: localHistory,
  notifications,
  open,
  onClose,
  onDismiss,
  onDismissAll,
  onOpenReview,
  onOpenUnfinished,
  onSaveData,
}: {
  data: PlannerData;
  lang: Language;
  gentle?: GentleContext;
  noticeOwner?: string;
  announcements?: import("../types").Settings["dismissedAnnouncements"];
  notifications: ProactiveNotification[];
  open: boolean;
  onClose: () => void;
  onDismiss: (notification: ProactiveNotification) => void;
  onDismissAll?: (notifications: ProactiveNotification[]) => void;
  onOpenReview: (notification?: ProactiveNotification) => void;
  onOpenUnfinished: (notification: ProactiveNotification) => void;
  onSaveData: (data: PlannerData) => void;
}) {
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [newTaskTitles, setNewTaskTitles] = useState<Record<string, string>>({});
  const [shared,setShared] = useState<{owner:string; rows:typeof localHistory}>();
  useEffect(()=>{
    if (!open || !noticeOwner) return;
    let active = true;
    void noticeHistory(noticeOwner,localHistory || []).then(rows=>{
      if(active) setShared({owner:noticeOwner,rows});
    }).catch(()=>{});
    return ()=>{active=false;};
  },[open,noticeOwner,localHistory]);
  const announcements = shared && shared.owner===noticeOwner ? shared.rows : localHistory;
  const presence = useMotionPresence(open);
  const panelRef = useRef<HTMLElement>(null);
  useModalFocus(open && !presence.closing, panelRef);
  useEffect(() => {
    if (!open || presence.closing || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable));
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(".df-proactive-center-item, .df-notice-history summary") || []);
        if (items.length > 0) {
          event.preventDefault();
          const cur = items.findIndex((el) => el === document.activeElement || el.contains(document.activeElement));
          const dir = event.key === "ArrowDown" ? 1 : -1;
          const next = cur === -1 ? (dir > 0 ? 0 : items.length - 1) : (cur + dir + items.length) % items.length;
          items[next]?.focus();
        }
      } else if (event.shiftKey && event.key.toUpperCase() === "C" && notifications.length > 0) {
        event.preventDefault();
        if (onDismissAll) onDismissAll(notifications);
        else notifications.forEach(onDismiss);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, presence.closing, onClose, notifications, onDismiss, onDismissAll]);

  if (!presence.present) return null;
  const logGap = (item: ProactiveNotification) => {
    const metadata = item.metadata;
    if (!metadata?.date || !metadata.startTime || !metadata.endTime) return;
    const selected = selection[item.id];
    const title = selected === "__new__" ? (newTaskTitles[item.id] || "").trim() : "";
    if (!selected || (selected === "__new__" && !title)) return;
    onSaveData(recordGapActivity(data, {
      taskId: selected === "__new__" ? undefined : selected,
      newTaskTitle: title,
      date: metadata.date,
      startTime: metadata.startTime,
      endTime: metadata.endTime,
    }));
    setSelection((current) => ({ ...current, [item.id]: "" }));
    setNewTaskTitles((current) => ({ ...current, [item.id]: "" }));
    onDismiss(item);
  };

  const empty = !announcements?.length && notifications.length === 0
    ? <EmptyState compact title={lang === "zh" ? "目前没有新的提醒" : "You’re all caught up"} /> : null;
  return <div className="df-proactive-center-layer" data-workspace-backdrop data-motion-closing={presence.closing || undefined} inert={presence.closing} role="presentation" onMouseDown={onClose}>
    <section ref={panelRef} tabIndex={-1} className="df-proactive-center" data-workspace-panel role="dialog" aria-modal="true" aria-labelledby="df-proactive-center-title" onMouseDown={(event) => event.stopPropagation()}>
      <header className="df-proactive-center-head">
        <div><strong id="df-proactive-center-title">{lang === "zh" ? "通知中心" : "Notification center"}</strong>{(!gentle || notifications.length > 0) && <small>{lang === "zh" ? `${notifications.length} 条助理消息` : `${notifications.length} assistant message${notifications.length === 1 ? "" : "s"}`}</small>}</div>
        <span className="df-proactive-center-head-actions">
          {(!gentle || notifications.length > 0) && <Button variant="ghost" disabled={notifications.length === 0} data-shortcut-tip={gentle ? (lang === "zh" ? "清除助理消息" : "Clear messages") : (lang === "zh" ? "一键清除" : "Clear all")} data-shortcut-keys="Shift+C" onClick={() => (onDismissAll ? onDismissAll(notifications) : notifications.forEach(onDismiss))}>{gentle ? (lang === "zh" ? "清除助理消息" : "Clear messages") : (lang === "zh" ? "一键清除" : "Clear all")}</Button>}
          <CloseButton className="df-proactive-center-close" data-shortcut-tip={lang === "zh" ? "关闭通知中心" : "Close notifications"} data-shortcut-keys="Esc" onClick={onClose} label={lang === "zh" ? "关闭通知中心" : "Close notifications"} />
        </span>
      </header>
      <div className="df-proactive-center-list">
        {announcements?.map(item => <details key={item.revision} className="df-notice-history">
          <summary>{lang === "zh" ? "公告" : "Announcement"} · {(lang === "zh" ? item.zh || item.en : item.en || item.zh)?.slice(0, 32)}</summary>
          <p>{lang === "zh" ? item.zh || item.en : item.en || item.zh}</p>
        </details>)}
        {gentle?.scope ? <GentleReminderList key={gentle.scope} context={gentle} lang={lang} data={data} empty={empty} /> : empty}
        {notifications.map((item) => <article key={item.id} tabIndex={-1} data-alt-select="notification" className="df-proactive-center-item">
          <CloseButton className="df-proactive-center-item-dismiss" onClick={() => onDismiss(item)} label={lang === "zh" ? `关闭${item.title}` : `Dismiss ${item.title}`} />
          <div className="df-proactive-center-item-copy"><strong>{item.title}</strong><p>{item.body}</p></div>
          {item.kind === "daily_review" && <button type="button" className="df-proactive-center-action" onClick={() => onOpenReview(item)}>{lang === "zh" ? "打开每日复盘" : "Open daily review"}</button>}
          {item.kind === "unfinished_tasks" && <button type="button" className="df-proactive-center-action" onClick={() => onOpenUnfinished(item)}>{lang === "zh" ? "确认未完成任务" : "Review incomplete tasks"}</button>}
          {item.kind === "gap_check" && item.metadata?.date && <div className="df-proactive-center-gap">
            <select value={selection[item.id] || ""} onChange={(event) => {
              const nextValue = event.target.value;
              setSelection((current) => ({ ...current, [item.id]: nextValue }));
              if (nextValue !== "__new__") setNewTaskTitles((current) => ({ ...current, [item.id]: "" }));
            }} aria-label={lang === "zh" ? "选择实际执行的任务" : "Choose completed task"}>
              <option value="">{lang === "zh" ? "选择任务…" : "Choose task…"}</option>
              <option value="__new__">{lang === "zh" ? "+ 新建任务" : "+ New task"}</option>
              {data.tasks.filter((task) => !task.completed).map((task) => <option value={task.id} key={task.id}>{task.title}</option>)}
            </select>
            {selection[item.id] === "__new__" && <input
              type="text"
              className="df-proactive-gap-input"
              value={newTaskTitles[item.id] || ""}
              onChange={(event) => setNewTaskTitles((current) => ({ ...current, [item.id]: event.target.value }))}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  logGap(item);
                }
              }}
              placeholder={lang === "zh" ? "输入新任务名称" : "Enter new task title"}
              aria-label={lang === "zh" ? "新任务名称" : "New task title"}
            />}
            <button
              type="button"
              className="df-proactive-center-action"
              disabled={!selection[item.id] || (selection[item.id] === "__new__" && !(newTaskTitles[item.id] || "").trim())}
              onClick={() => logGap(item)}
            >{lang === "zh" ? "补记" : "Log"}</button>
          </div>}
        </article>)}
      </div>
    </section>
  </div>;
}
