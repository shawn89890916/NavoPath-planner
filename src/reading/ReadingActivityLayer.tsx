import { TaskBlock, TaskBlockContent, TaskBlockRow, TaskCheckbox } from "../components/TaskBlock";
import { timelineColumnBounds } from "../timelineGeometry";
import type { Language, Project, Task, TimeEntry } from "../types";
import type { ReadingLibrary } from "./model";

const SLOT_MINUTES = 15;
const SLOT_MS = SLOT_MINUTES * 60_000;
const MERGE_GAP_MS = 30 * 60_000;

type Props = {
  entries: readonly TimeEntry[];
  tasks: readonly Task[];
  projects?: readonly Project[];
  library: ReadingLibrary | null;
  visibleDates: readonly string[];
  pixelsPerMinute: number;
  lang: Language;
  topFor: (date: string, time: string) => number;
  columnForDate?: (date: string) => number;
  columnWidth?: number;
  columnEndGap?: number;
};

type DaySegment = {
  id: string;
  groupKey: string;
  title: string;
  projectColor: string;
  segStart: number;
  segEnd: number;
  rawMinutes: number;
};

type MergedSession = {
  id: string;
  groupKey: string;
  title: string;
  projectColor: string;
  firstStart: number;
  lastRawEnd: number;
  rawMinutes: number;
};

function localTime(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * Renders WeRead external reading sessions using canonical scheduled TaskBlocks,
 * snapped to 15-minute slots with merged nearby sessions, zero overlap, and
 * engagement% calibrated so `slotMinutes * engagement%` matches actual duration.
 */
export default function ReadingActivityLayer({
  entries,
  tasks,
  projects = [],
  library,
  visibleDates,
  pixelsPerMinute,
  lang,
  topFor,
  columnForDate,
  columnWidth,
  columnEndGap = 4,
}: Props) {
  if (!visibleDates.length) return null;

  const bookIdByTask = new Map((library?.taskLinks ?? []).map((link) => [link.taskId, link.bookId]));
  const bookTitleById = new Map((library?.books ?? []).map((book) => [book.id, book.title]));
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const projectColorById = new Map(projects.map((project) => [String(project.id), project.color]));
  const segmentsByDay = new Map<string, DaySegment[]>();

  const dayRanges = visibleDates.map((day) => {
    const start = new Date(`${day}T00:00:00`).getTime();
    const endDate = new Date(`${day}T00:00:00`);
    endDate.setDate(endDate.getDate() + 1);
    return { day, start, end: endDate.getTime() };
  });

  for (const entry of entries) {
    if (entry.source !== "external" || entry.external?.provider !== "weread") continue;
    const startAt = Date.parse(entry.startAt);
    const endAt = Date.parse(entry.endAt);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) continue;

    const totalEntryMinutes = entry.durationMinutes > 0 ? entry.durationMinutes : (endAt - startAt) / 60_000;
    const linkedBookId = bookIdByTask.get(entry.taskId);
    const linkedTask = taskById.get(entry.taskId);
    const title = (linkedBookId ? bookTitleById.get(linkedBookId) : undefined)
      || linkedTask?.title
      || (lang === "zh" ? "阅读" : "Reading");
    const groupKey = linkedBookId || entry.taskId || title;
    const projectColor = (linkedTask?.projectId && projectColorById.get(String(linkedTask.projectId))) || "var(--navo-sage)";

    for (const { day, start, end } of dayRanges) {
      const segStart = Math.max(startAt, start);
      const segEnd = Math.min(endAt, end);
      if (segEnd <= segStart) continue;
      const segRawMinutes = totalEntryMinutes * ((segEnd - segStart) / (endAt - startAt));
      const list = segmentsByDay.get(day) || [];
      list.push({ id: entry.id, groupKey, title, projectColor, segStart, segEnd, rawMinutes: segRawMinutes });
      segmentsByDay.set(day, list);
    }
  }

  const blocks: Array<{
    key: string;
    title: string;
    projectColor: string;
    engagement: number;
    top: number;
    height: number;
    label: string;
    meta: string;
    columnStyle: Record<string, string | number>;
  }> = [];

  for (const { day, start: dayStartMs, end: dayEndMs } of dayRanges) {
    const column = columnForDate?.(day);
    if (columnForDate && (column === undefined || column < 0 || columnWidth === undefined || columnWidth <= 0)) continue;
    const daySegments = segmentsByDay.get(day);
    if (!daySegments?.length) continue;

    daySegments.sort((a, b) => a.segStart - b.segStart || a.segEnd - b.segEnd || a.id.localeCompare(b.id));

    const merged: MergedSession[] = [];
    for (const seg of daySegments) {
      const prev = merged[merged.length - 1];
      if (prev && prev.groupKey === seg.groupKey && seg.segStart - prev.lastRawEnd <= MERGE_GAP_MS) {
        prev.lastRawEnd = Math.max(prev.lastRawEnd, seg.segEnd);
        prev.rawMinutes += seg.rawMinutes;
      } else {
        merged.push({
          id: `${day}-${seg.id}`,
          groupKey: seg.groupKey,
          title: seg.title,
          projectColor: seg.projectColor,
          firstStart: seg.segStart,
          lastRawEnd: seg.segEnd,
          rawMinutes: seg.rawMinutes,
        });
      }
    }

    let cursorMs = dayStartMs;
    for (const group of merged) {
      const snappedStart = dayStartMs + Math.floor((group.firstStart - dayStartMs) / SLOT_MS) * SLOT_MS;
      const actualStart = Math.max(snappedStart, cursorMs);
      if (actualStart >= dayEndMs) continue;

      const maxAvailableSlots = Math.max(1, Math.floor((dayEndMs - actualStart) / SLOT_MS));
      const slots = Math.min(maxAvailableSlots, Math.max(1, Math.ceil(group.rawMinutes / SLOT_MINUTES)));
      const rangeMinutes = slots * SLOT_MINUTES;
      const actualEnd = actualStart + rangeMinutes * 60_000;
      cursorMs = actualEnd;

      const rawDisplayMinutes = Math.max(1, Math.round(group.rawMinutes));
      const engagement = Math.max(1, Math.min(100, Math.round((group.rawMinutes / rangeMinutes) * 100)));
      const columnStyle: Record<string, string | number> = column === undefined
        ? { left: 0, right: columnEndGap }
        : { ...timelineColumnBounds(columnWidth!, column, columnEndGap), right: "auto" };

      const height = Math.max(SLOT_MINUTES * pixelsPerMinute, rangeMinutes * pixelsPerMinute);
      const label = lang === "zh"
        ? `微信读书 · ${group.title} · ${rawDisplayMinutes} 分钟（${rangeMinutes} 分钟时段 · 投入度 ${engagement}%）`
        : `WeRead · ${group.title} · ${rawDisplayMinutes} min (${rangeMinutes}m slot · ${engagement}% engagement)`;
      const meta = lang === "zh" ? `微信读书 · ${rawDisplayMinutes}m` : `WeRead · ${rawDisplayMinutes}m`;

      blocks.push({
        key: group.id,
        title: group.title,
        projectColor: group.projectColor,
        engagement,
        top: topFor(day, localTime(new Date(actualStart))),
        height,
        label,
        meta,
        columnStyle,
      });
    }
  }

  if (!blocks.length) return null;

  return (
    <div className="df-reading-activity-layer" aria-label={lang === "zh" ? "实际阅读记录" : "Actual reading activity"}>
      {blocks.map((block) => {
        const isShort = block.height < 56;
        return (
          <TaskBlock
            key={block.key}
            as="div"
            variant="scheduled"
            appearance="calm"
            density={isShort ? "compact" : "normal"}
            engagement={block.engagement}
            projectColor={block.projectColor}
            lang={lang}
            className="df-time-block df-reading-activity-block"
            dataAttrs={{
              "activity-source": "weread",
              kind: "task",
              "schedule-size": isShort ? "short" : "normal",
            }}
            style={{ top: block.top, height: block.height, bottom: "auto", pointerEvents: "none", zIndex: 1, ...block.columnStyle }}
            ariaLabel={block.label}
            title={block.label}
          >
            <div className="df-time-card-shell">
              <TaskBlockRow className="df-time-card-row" align={isShort ? "center" : "start"}>
                <TaskCheckbox checked tone="solid" disabled lang={lang} />
                <TaskBlockContent
                  className="df-time-card-main"
                  title={isShort ? `${block.title} · ${block.meta}` : block.title}
                >
                  {!isShort && <span className="df-next df-time-card-next">{block.meta}</span>}
                </TaskBlockContent>
              </TaskBlockRow>
            </div>
          </TaskBlock>
        );
      })}
    </div>
  );
}
