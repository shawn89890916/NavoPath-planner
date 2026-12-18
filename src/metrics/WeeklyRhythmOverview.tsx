import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { resolveRhythmMode, type buildWeeklyRhythm, type RhythmMode, type RhythmRow } from "./weeklyRhythm";
import "./WeeklyRhythmOverview.css";

type Rhythm = ReturnType<typeof buildWeeklyRhythm>;
type Labels = Readonly<Record<string, string>>;
type Props = {
  rhythm: Rhythm;
  language: "zh" | "en";
  projects: Labels;
  projectColors?: Labels;
  tasks: Labels;
  mode?: RhythmMode;
  periodControls?: ReactNode;
  onModeChange?: (mode: RhythmMode) => void;
  onTaskClick?: (taskId: string, recordId?: string) => void;
};
const text = {
  zh: {
    title: "一周节奏", viewLabel: "统计视图", unit: "分钟", future: "未到日期", noTimer: "无计时记录", completed: "完成任务", tracked: "实际用时", plan: "计划分布", projects: "项目分布",
    other: "其他项目", unassigned: "无项目", task: "未命名任务", empty: "这段时间还没有记录",
    emptyProject: "暂无任务", allDay: "全天", ranges: ["上午", "下午", "晚上"],
    fromPlan: "包含重复计划", undated: (n: number) => `另有 ${n} 项已完成任务未记录日期`,
    completedSummary: (n: number) => `完成 ${n} 项任务`,
    trackedSummary: (time: string) => `已记录 ${time}`,
    byProject: (n: number) => `${n} 项任务`, progress: (n: number, full: number) => `${n} / ${full} 项完成`,
    time: (n: number) => n > 0 && n < 1 ? "<1 分钟" : n < 60 ? `${Math.round(n)} 分钟` : `${Math.floor(Math.round(n) / 60)} 小时 ${Math.round(n) % 60} 分钟`,
  },
  en: {
    title: "Weekly rhythm", viewLabel: "Statistics view", unit: "min", future: "Upcoming", noTimer: "No time logged", completed: "Tasks completed", tracked: "Time logged", plan: "Schedule", projects: "Projects",
    other: "Other projects", unassigned: "No project", task: "Unnamed task", empty: "No records for this period",
    emptyProject: "No tasks yet", allDay: "All day", ranges: ["Morning", "Afternoon", "Evening"],
    fromPlan: "Recurring plan", undated: (n: number) => `${n} completed without a recorded date`,
    completedSummary: (n: number) => `${n} ${n === 1 ? "task" : "tasks"} completed`,
    trackedSummary: (time: string) => `${time} logged`,
    byProject: (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`, progress: (n: number, full: number) => `${n} of ${full} completed`,
    time: (n: number) => n > 0 && n < 1 ? "<1 min" : n < 60 ? `${Math.round(n)} min` : `${Math.floor(Math.round(n) / 60)} h ${Math.round(n) % 60} min`,
  },
};
type Entry = {
  key: string;
  label: string;
  rows: RhythmRow[];
};
const measure = (rows: RhythmRow[]) => rows.reduce((sum, row) => sum + row.contribution, 0);
const dimensions = (size: number) => ({ "--df-rhythm-size": `${size}%` }) as CSSProperties;

export default function WeeklyRhythmOverview({ rhythm, language, tasks, projects, projectColors, mode, periodControls, onModeChange, onTaskClick }: Props) {
  const i18n = text[language];
  const locale = language === "zh" ? "zh-CN" : "en";
  const detailId = useId();
  const headingId = useId();
  const [chosenMode, setChosenMode] = useState<RhythmMode>();
  const [selection, setSelection] = useState<{ key: string; week: string; mode: RhythmMode }>();
  const { days } = rhythm;
  const current = resolveRhythmMode(days, mode ?? chosenMode);
  const week = days[0]?.date ?? "";
  const active = selection?.week === week && selection.mode === current ? selection.key : null;
  const pick = (key: string) => setSelection(active === key ? undefined : { key, week, mode: current });
  const available: RhythmMode[] = [
    ...(days.some(day => day.completed.length) ? ["completed" as const] : []),
    ...(days.some(day => day.tracked.length) ? ["tracked" as const] : []),
    ...(days.some(day => day.plan.some(cell => cell.length) || day.allDay.length) ? ["plan" as const] : []),
    ...(rhythm.workspaceTasks.length ? ["projects" as const] : []),
  ];
  const options = Array.from(new Set([current, ...available]));
  const fmt = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
  const fullDate = (date: string) => fmt(date, { weekday: "long", month: "short", day: "numeric" });
  const headings = days.map(day => fmt(day.date, { weekday: language === "zh" ? "narrow" : "short" }));
  const projectName = (id: string) => projects[id] ?? i18n.unassigned;
  const count = (n: number) => current === "tracked" ? i18n.time(n) : i18n.byProject(n);
  const [first, last] = [days[0], days.at(-1)];
  const dates = first && last ? `${fmt(first.date, { month: "short", day: "numeric" })} – ${fmt(last.date, { month: "short", day: "numeric" })}` : "";

  let chart: ReactNode;
  let description: string | undefined;
  let detail: Entry | undefined;
  if (current === "completed" || current === "tracked") {
    const entries = days.map(day => {
      const future = Boolean(rhythm.today && day.date > rhythm.today);
      return { key: day.date, label: fullDate(day.date), rows: future ? [] : day[current], future };
    });
    const sum = measure(entries.flatMap(entry => entry.rows));
    const max = Math.max(1, ...entries.map(entry => measure(entry.rows)));
    const groups = new Map<string, number>();
    for (const { rows } of entries) for (const row of rows) groups.set(row.projectId, (groups.get(row.projectId) ?? 0) + row.contribution);
    const mainProjects = Array.from(groups).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id);
    const legend = mainProjects.map(projectName);
    const shades = Object.fromEntries(mainProjects.flatMap((id, i) => {
      const color = projectColors?.[id];
      return typeof color === "string" && /^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(color) ? [[`--df-rhythm-project-${i + 1}`, color]] : [];
    })) as CSSProperties;
    if (groups.size > mainProjects.length) legend.push(i18n.other);
    description = sum > 0 ? (current === "completed" ? i18n.completedSummary(sum) : i18n.trackedSummary(i18n.time(sum))) : undefined;
    detail = entries.find(entry => entry.key === active && !entry.future);
    chart = <div className="df-rhythm-composition" style={shades}>
      {current === "tracked" && sum > 0 && <span className="df-rhythm-chart-unit">{i18n.unit}</span>}
      {sum > 0 ? <div className="df-rhythm-week" role="group" aria-label={current === "tracked" ? `${i18n.tracked} (${i18n.unit})` : i18n.completed}>
        {entries.map((entry, i) => {
          const total = measure(entry.rows);
          const parts = [0, 0, 0];
          for (const row of entry.rows) {
            const idx = mainProjects.indexOf(row.projectId);
            parts[idx < 0 ? 2 : idx] += row.contribution;
          }
          if (entry.future) return <span className="df-rhythm-day df-rhythm-upcoming" key={entry.key}
            role="img" aria-label={`${entry.label}, ${i18n.future}`}>
            <span className="df-rhythm-axis" aria-hidden="true" />
            <span className="df-rhythm-weekday" aria-hidden="true">{headings[i]}</span>
            <span className="df-rhythm-value" aria-hidden="true">—</span>
          </span>;
          return <button type="button" className="df-rhythm-day" key={entry.key} aria-expanded={active === entry.key}
            aria-controls={detailId} aria-label={`${entry.label}, ${current === "tracked" && !entry.rows.length ? i18n.noTimer : count(total)}`} onClick={() => pick(entry.key)}>
            <span className="df-rhythm-axis" aria-hidden="true">
              <span className="df-rhythm-bar" style={dimensions(100 * total / max)}>
                {total > 0 && parts.map((part, p) => part > 0 && <span key={p} data-series={p} style={dimensions(100 * part / total)} />)}
              </span>
            </span>
            <span className="df-rhythm-weekday" aria-hidden="true">{headings[i]}</span>
            <span className="df-rhythm-value" aria-hidden="true">{current === "tracked" ? (!entry.rows.length ? "—" : total < 1 ? "<1" : Math.round(total)) : total}</span>
          </button>;
        })}
      </div> : <p className="df-rhythm-empty">{i18n.empty}</p>}
      {legend.length > 0 && <ul className="df-rhythm-legend">{legend.map((name, i) => <li key={i}>
        <span data-series={i} aria-hidden="true" />{name}</li>)}</ul>}
      {current === "completed" && rhythm.undatedCompleted > 0 && <p className="df-rhythm-empty">{i18n.undated(rhythm.undatedCompleted)}</p>}
    </div>;
  } else if (current === "plan") {
    const periods = [...i18n.ranges, i18n.allDay];
    const cells = periods.map((name, p) => days.map(day => ({
      key: day.date + ":" + p, label: `${fullDate(day.date)} · ${name}`, rows: p === 3 ? day.allDay : day.plan[p] ?? [],
    })));
    const max = Math.max(1, ...cells.slice(0, 3).flat().map(cell => cell.rows.length));
    detail = cells.flat().find(cell => cell.key === active);
    chart = cells.flat().some(cell => cell.rows.length) ? <div className="df-rhythm-plan">
      <span aria-hidden="true" />
      {days.map((day, i) => <span key={day.date} aria-hidden="true">{headings[i]}</span>)}
      {cells.map((group, p) => <div className="df-rhythm-plan-row" key={p}>
        <span>{periods[p]}</span>
        {group.map(cell => <button type="button" key={cell.key} data-all-day={p === 3 ? "true" : undefined}
          style={dimensions(p === 3 || !cell.rows.length ? 0 : 8 + 36 * cell.rows.length / max)}
          aria-label={`${cell.label}, ${count(cell.rows.length)}`} aria-expanded={active === cell.key} aria-controls={detailId}
          onClick={() => pick(cell.key)}>{cell.rows.length || "·"}</button>)}
      </div>)}
    </div> : <p className="df-rhythm-empty">{i18n.empty}</p>;
  } else {
    const cohort = rhythm.plannedByTask.length ? rhythm.plannedByTask : rhythm.workspaceTasks;
    const grouped = new Map<string, typeof cohort>();
    for (const task of cohort) {
      const rows = grouped.get(task.projectId) ?? [];
      rows.push(task);
      grouped.set(task.projectId, rows);
    }
    const groups = Array.from(grouped).sort((a, b) => b[1].length - a[1].length);
    const chosen = active === null ? undefined : grouped.get(active);
    if (chosen && active !== null) detail = {
      key: active, label: projectName(active),
      rows: chosen.map(task => ({ taskId: task.taskId, projectId: task.projectId, day: "", contribution: 1 })),
    };
    const max = Math.max(1, ...groups.map(([, rows]) => rows.length));
    chart = groups.length ? <div className="df-rhythm-projects">{groups.map(([id, items]) => {
      const completed = items.filter(task => task.completed).length;
      return <button type="button" key={id} aria-expanded={active === id} aria-controls={detailId}
        aria-label={`${projectName(id)}, ${i18n.progress(completed, items.length)}`} onClick={() => pick(id)}>
        <span className="df-rhythm-project-label">{projectName(id)}<span>{i18n.progress(completed, items.length)}</span></span>
        <span className="df-rhythm-project-track" aria-hidden="true">
          <span className="df-rhythm-project-total" style={dimensions(100 * items.length / max)}>
            <span style={dimensions(100 * completed / items.length)} />
          </span>
        </span>
      </button>;
    })}</div> : <p className="df-rhythm-empty">{i18n.emptyProject}</p>;
  }

  return <section className="df-rhythm" aria-labelledby={headingId}>
    <header className="df-rhythm-header">
      <div className="df-rhythm-heading">
        <h3 id={headingId}>{current === "projects" && !rhythm.plannedByTask.length ? i18n.projects : i18n.title}</h3>
        {(current !== "projects" || rhythm.plannedByTask.length > 0) && dates && <p>{dates}</p>}
      </div>
      <div className="df-rhythm-tools">
        {periodControls}
        {options.length > 1 && <select className="df-rhythm-mode" aria-label={i18n.viewLabel} value={current} onChange={event => {
          const val = event.currentTarget.value as RhythmMode;
          setChosenMode(val);
          setSelection(undefined);
          onModeChange?.(val);
        }}>
          {options.map(id => <option key={id} value={id}>{i18n[id]}</option>)}
        </select>}
      </div>
    </header>
    {description ? <p className="df-rhythm-summary">{description}</p> : current === "plan" && options.length === 1 ? <h4 className="df-rhythm-summary">{i18n.plan}</h4> : null}
    {chart}
    <div id={detailId} aria-live="polite">
      {detail && <div className="df-rhythm-detail" key={detail.key}>
        <h4>{detail.label}</h4>
        {detail.rows.length ? <ul>
          {detail.rows.map(row => <li key={JSON.stringify([row.taskId, row.recordId, row.day])}>
            {onTaskClick && tasks[row.taskId] ? <button type="button" onClick={() => onTaskClick(row.taskId, row.recordId)}>{tasks[row.taskId]}</button>
              : <span>{tasks[row.taskId] ?? i18n.task}</span>}
            {current === "tracked" ? <span>{i18n.time(row.contribution)}</span> : row.projected ? <span>{i18n.fromPlan}</span> : null}
          </li>)}
        </ul> : <p className="df-rhythm-empty">{i18n.empty}</p>}
      </div>}
    </div>
  </section>;
}
