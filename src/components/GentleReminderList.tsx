import { useEffect, useState, type ReactNode } from "react";
import type { Language, PlannerData, Project, Task } from "../types";
import { gentleLabels, useGentlePreferences } from "../useGentlePreferences";
import { localGentleReminders } from "../utils/localGentleReminders";
import { Button } from "./UiPrimitives";

export type GentleContext = {
  scope: string;
  timerId?: string | null;
  onTask: (task: Task) => void;
  onProject: (project: Project) => void;
};

export function GentleReminderList({ context, data, lang, empty }: {
  context: GentleContext; data: PlannerData; lang: Language; empty?: ReactNode;
}) {
  const { prefs, update } = useGentlePreferences(context.scope);
  const [undo, setUndo] = useState("");
  const [, refresh] = useState(0);
  useEffect(() => {
    const tick = () => refresh(n => n + 1);
    const timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, []);
  const now = new Date();
  const items = localGentleReminders(data, now, prefs, context.timerId);
  const zh = lang === "zh";
  function hide(key: string, until: number) {
    update(current => {
      const hidden = Object.fromEntries(Object.entries(current.hidden ?? {}).filter(([, t]) => t > Date.now()));
      hidden[key] = until;
      return { ...current, hidden };
    });
    setUndo(key);
  }
  const canUndo = (prefs.hidden?.[undo] ?? 0) > now.getTime();
  if (!items.length && !canUndo) return empty;
  return <section className="df-gentle-list">
    <div className="df-proactive-center-gap">
      <small>{gentleLabels.all[zh ? 0 : 1]} · {items.length}</small>
      {canUndo && <Button variant="ghost" onClick={() => {
        update(current => {
          const hidden = { ...current.hidden };
          delete hidden[undo];
          return { ...current, hidden };
        });
        setUndo("");
      }}>{zh ? "撤销隐藏" : "Undo hide"}</Button>}
    </div>
    {items.map(({ item, kind, date, id, target }) =>
      <article key={id} className="df-proactive-center-item">
        <div className="df-proactive-center-item-copy">
          <strong>{item.title}</strong>
          <p>{gentleLabels[kind][zh ? 0 : 1]} · {date}</p>
        </div>
        <div className="df-proactive-center-gap">
          <Button variant="ghost" onClick={() => kind === "quiet" ? context.onProject(item) : context.onTask(item)}>{zh ? "查看" : "View"}</Button>
          <Button variant="ghost" onClick={() => hide(target, Date.now() + 4 * 3600_000)}>{zh ? "4 小时后" : "In 4 hours"}</Button>
          <Button variant="ghost" onClick={() => hide(id, Number.MAX_SAFE_INTEGER)}>{zh ? "忽略" : "Ignore"}</Button>
        </div>
      </article>)}
  </section>;
}
