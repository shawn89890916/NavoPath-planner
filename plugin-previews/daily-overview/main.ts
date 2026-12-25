import type { PluginContextV2, PluginModuleV2, V2DailyTask } from "../../integrations/navopath-plugin-api/v2";

function textFor(ctx: PluginContextV2) {
  return (zh: string, en: string) => ctx.language === "zh" ? zh : en;
}

function mountOverview(ctx: PluginContextV2, container: HTMLElement, refreshers: Set<() => void>) {
  const t = textFor(ctx), doc = container.ownerDocument;
  const root = doc.createElement("section");
  const top = doc.createElement("div");
  top.style.display = "flex";
  top.style.justifyContent = "space-between";
  top.style.alignItems = "baseline";
  top.style.gap = "var(--space-3)";
  const day = doc.createElement("h2");
  const refreshButton = doc.createElement("button");
  refreshButton.type = "button";
  refreshButton.className = "ui-button ui-button--ghost";
  refreshButton.textContent = t("刷新", "Refresh");
  top.append(day, refreshButton);
  const status = doc.createElement("p");
  status.setAttribute("role", "status");
  const body = doc.createElement("div");
  root.append(top, status, body);
  container.append(root);
  const lifetime = new AbortController();
  const active = () => !lifetime.signal.aborted && !ctx.signal.aborted;
  let revision = 0;
  let date = "";

  function group(title: string, rows: readonly string[], empty: string) {
    const section = doc.createElement("section");
    const heading = doc.createElement("h3");
    heading.textContent = title + " (" + rows.length + ")";
    section.append(heading);
    if (!rows.length) {
      const message = doc.createElement("p");
      message.className = "df-empty-state";
      message.dataset.compact = "true";
      message.textContent = empty;
      section.append(message);
    } else {
      const list = doc.createElement("ul");
      list.className = "ui-divided-list";
      for (const row of rows) {
        const item = doc.createElement("li");
        item.textContent = row;
        item.style.overflowWrap = "anywhere";
        list.append(item);
      }
      section.append(list);
    }
    return section;
  }

  const taskLine = (task: V2DailyTask) => [task.title, task.projectTitle, task.dueDate].filter(Boolean).join(" · ");

  async function render() {
    const run = ++revision;
    try {
      const snapshot = await ctx.dailyOverview.read();
      if (!active() || run !== revision) return;
      date = snapshot.date;
      day.textContent = new Date(date + "T12:00:00").toLocaleDateString(ctx.language, {
        weekday: "long", year: "numeric", month: "long", day: "numeric",
      });
      const calendar = snapshot.calendar.map(event => {
        const time = event.startTime || t("全天", "All day");
        return time + (event.endTime ? "–" + event.endTime : "") + " · " + event.title;
      });
      body.replaceChildren(
        group(t("今天的任务", "Today's tasks"), snapshot.today.map(taskLine), t("今天没有任务。", "No tasks for today.")),
        group(t("逾期任务", "Overdue tasks"), snapshot.overdue.map(taskLine), t("没有逾期任务。", "No overdue tasks.")),
        group(t("日历与课程安排", "Calendar & classes"), calendar, t("今天没有日历事件或课程。可在日历或「课表」插件中添加。", "No calendar events or classes today. Add events in Calendar or Class Timetable.")),
      );
      status.textContent = "";
    } catch {
      if (active() && run === revision) status.textContent = t("暂时无法读取每日概览。", "Could not load Daily Overview.");
    }
  }

  const repaint = () => { void render(); };
  refreshButton.addEventListener("click", repaint, { signal: lifetime.signal });
  const unsubscribe = ctx.dailyOverview.subscribe(repaint);
  refreshers.add(repaint);
  const interval = doc.defaultView?.setInterval(() => {
    const now = new Date();
    const formatted = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
    if (formatted !== date) repaint();
  }, 60_000);
  repaint();
  return async () => {
    lifetime.abort();
    if (interval !== undefined) doc.defaultView?.clearInterval(interval);
    refreshers.delete(repaint);
    root.remove();
    await unsubscribe();
  };
}

const plugin: PluginModuleV2 = {
  onload(ctx) {
    const t = textFor(ctx);
    const refreshers = new Set<() => void>();
    ctx.ui.registerWorkspacePage({
      id: "today", name: t("每日概览", "Daily Overview"),
      mount: root => mountOverview(ctx, root, refreshers),
    });
    ctx.ui.registerCommand({
      id: "summary", name: t("刷新今日概览摘要", "Refresh daily summary"),
      async run() {
        const { today, overdue, calendar } = await ctx.dailyOverview.read();
        ctx.ui.toast(t(
          `今日 ${today.length} 项 · 逾期 ${overdue.length} 项 · 日历 ${calendar.length} 项`,
          `${today.length} today · ${overdue.length} overdue · ${calendar.length} calendar`,
        ));
        refreshers.forEach(refresh => refresh());
      },
    });
  },
};
export default plugin;
