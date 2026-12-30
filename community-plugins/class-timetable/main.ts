import {
  addDaysIso,
  listTimetables,
  mergeTimetable,
  normalizeOverrides,
  removeTimetable,
  rescheduleOccurrenceInData,
  restoreOccurrenceInData,
  setDaySwapInData,
  setHolidaysInData,
  skipOccurrenceInData,
  toMinutes,
  updateTimetable,
  weekdayOf,
} from "./parser";
import { mountTimetableCalendar, type TimetableAdapter } from "./calendarUi";

function createV1Adapter(ctx: any, account: string): TimetableAdapter {
  const isCurrent = () => ctx.app.getAccountId() === account;
  const save = async (transform: (data: any) => any): Promise<() => Promise<void>> => {
    const prev = ctx.app.getData();
    const prevEvents = prev.events;
    const prevOverrides = prev.timetableOverrides;
    const next = transform(prev);
    if (next !== prev && isCurrent()) await ctx.app.saveData(next);
    return async () => {
      if (!isCurrent()) return;
      const current = ctx.app.getData();
      await ctx.app.saveData({ ...current, events: prevEvents, timetableOverrides: prevOverrides });
    };
  };

  return {
    zh: ctx.language === "zh",
    async read() {
      const data = ctx.app.getData();
      const courses = (data.events || []).filter((e: any) => e.fixedCourse === true);
      const groups = listTimetables(data).map(g => ({
        id: g.id, name: g.name, color: g.color, hidden: g.hidden, count: g.events.length,
      }));
      const rawOpacity = Number(ctx.settings.get().overlapTaskOpacity);
      return {
        courses,
        groups,
        overrides: normalizeOverrides(data.timetableOverrides),
        overlapOpacity: Number.isFinite(rawOpacity) ? rawOpacity : 100,
      };
    },
    subscribe(listener) {
      return ctx.events.on("data:changed", listener);
    },
    setHolidays: (dates, enabled, timetableIds) => save(data => setHolidaysInData(data, dates, enabled, timetableIds)),
    setDaySwap: (date, sourceWeekday, timetableIds) => save(data => setDaySwapInData(data, date, sourceWeekday, timetableIds)),
    skipOccurrence: (courseId, date) => save(data => skipOccurrenceInData(data, courseId, date)),
    restoreOccurrence: (courseId, date) => save(data => restoreOccurrenceInData(data, courseId, date)),
    rescheduleOccurrence: (courseId, occurrenceDate, target) => save(data => rescheduleOccurrenceInData(data, courseId, occurrenceDate, target)),
    async createCourse(input) {
      await save(data => {
        const now = new Date().toISOString();
        const id = `course_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
        const event: any = {
          id,
          title: input.title,
          date: input.date,
          startDate: input.date,
          endDate: input.date,
          startTime: input.startTime,
          endTime: input.endTime,
          category: "personal",
          details: input.details || "",
          imported: true,
          fixedCourse: true,
          createdAt: now,
          updatedAt: now,
          ...(input.repeat !== "none" ? {
            recurrence: {
              mode: "scheduled",
              frequency: input.repeat,
              startDate: input.date,
              startTime: input.startTime,
              durationMinutes: toMinutes(input.endTime) - toMinutes(input.startTime),
              ...(input.endDate ? { endDate: input.endDate } : {}),
            },
          } : {}),
          ...(input.timetableId && input.timetableId !== "legacy" ? {
            timetableId: input.timetableId,
            timetableName: input.timetableName || "",
            timetableColor: input.timetableColor || "#e0987a",
          } : input.timetableColor ? { timetableColor: input.timetableColor } : {}),
        };
        return { ...data, events: [...data.events, event] };
      });
    },
    async updateCourse(courseId, patch) {
      await save(data => {
        const now = new Date().toISOString();
        const events = data.events.map((e: any) => {
          if (!e.fixedCourse || e.id !== courseId) return e;
          const startTime = patch.startTime ?? e.startTime;
          const endTime = patch.endTime ?? e.endTime;
          const date = patch.date ?? e.date;
          const repeat = patch.repeat ?? (e.recurrence?.frequency === "biweekly" ? "biweekly" : e.recurrence?.frequency === "weekly" ? "weekly" : "none");
          const next: any = {
            ...e,
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.details !== undefined ? { details: patch.details } : {}),
            date,
            startDate: date,
            endDate: date,
            startTime,
            endTime,
            updatedAt: now,
          };
          if (repeat === "none") delete next.recurrence;
          else next.recurrence = {
            mode: "scheduled",
            frequency: repeat,
            startDate: date,
            startTime,
            durationMinutes: toMinutes(endTime) - toMinutes(startTime),
            ...(e.recurrence?.endDate ? { endDate: e.recurrence.endDate } : {}),
          };
          void addDaysIso; void weekdayOf;
          return next;
        });
        return { ...data, events };
      });
    },
    removeCourse: (courseId) => save(data => ({ ...data, events: data.events.filter((e: any) => e.id !== courseId) })),
    async importCourses(events, name, color) {
      await save(data => mergeTimetable(data, events, { id: crypto.randomUUID(), name, color }));
    },
    async updateGroup(id, patch) {
      await save(data => updateTimetable(data, id, patch));
    },
    removeGroup: (id) => save(data => removeTimetable(data, id)),
    async setOverlapOpacity(value) {
      if (isCurrent()) await ctx.settings.save({ overlapTaskOpacity: value });
    },
  };
}

export default {
  onload(ctx: any) {
    const zh = ctx.language === "zh";
    const name = zh ? "课表" : "Class timetable";
    ctx.calendar.registerBackground((event: any) => event.fixedCourse === true && !event.timetableHidden);
    const mount = (container: HTMLElement) => mountTimetableCalendar(container, createV1Adapter(ctx, ctx.app.getAccountId()));
    ctx.ui.registerPage(name, mount);
    if (typeof ctx.settings?.registerPage === "function") {
      ctx.settings.registerPage(name, mount);
    }
  },
};
