import type { CalendarEvent, TimetableOverrides } from "../../src/types";
import {
  addDaysIso,
  findOverlappingCourses,
  localIsoDate,
  parseTimetableJson,
  projectDayCourses,
  TIMETABLE_COLORS,
  toMinutes,
  weekdayOf,
} from "./parser";

export interface TimetableGroupSnapshot {
  id: string;
  name: string;
  color: string;
  hidden: boolean;
  count: number;
}

export interface TimetableSnapshot {
  courses: CalendarEvent[];
  groups: TimetableGroupSnapshot[];
  overrides: TimetableOverrides;
  overlapOpacity: number;
}

export interface TimetableAdapter {
  zh: boolean;
  read(): Promise<TimetableSnapshot>;
  subscribe(listener: () => void): () => void;
  setHolidays(dates: string[], enabled: boolean, timetableIds?: string[]): Promise<() => Promise<void>>;
  setDaySwap(date: string, sourceWeekday: number | null, timetableIds?: string[]): Promise<() => Promise<void>>;
  skipOccurrence(courseId: string, date: string): Promise<() => Promise<void>>;
  restoreOccurrence(courseId: string, date: string): Promise<() => Promise<void>>;
  rescheduleOccurrence(courseId: string, occurrenceDate: string, target: { date: string; startTime: string; endTime: string; details?: string; scope: "single" | "series" }): Promise<() => Promise<void>>;
  createCourse(input: { title: string; date: string; startTime: string; endTime: string; details?: string; repeat: "none" | "weekly" | "biweekly"; endDate?: string; timetableId?: string; timetableName?: string; timetableColor?: string }): Promise<void>;
  updateCourse(courseId: string, patch: { title?: string; date?: string; startTime?: string; endTime?: string; details?: string; repeat?: "none" | "weekly" | "biweekly"; endDate?: string | null }): Promise<void>;
  removeCourse(courseId: string): Promise<() => Promise<void>>;
  importCourses(events: CalendarEvent[], groupName: string, color: string): Promise<void>;
  updateGroup(id: string, patch: { name?: string; color?: string; hidden?: boolean }): Promise<void>;
  removeGroup(id: string): Promise<() => Promise<void>>;
  setOverlapOpacity(value: number): Promise<void>;
}

const clampOpacity = (v: number) => Number.isFinite(v) ? Math.round(Math.max(80, Math.min(100, v)) / 5) * 5 : 100;

function monthRange(year: number, month: number): string[] {
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const start = addDaysIso(localIsoDate(first), -startOffset);
  const cells: string[] = [];
  for (let i = 0; i < 42; i++) cells.push(addDaysIso(start, i));
  // Collapse trailing empty row when month fits in 5 rows.
  if (Number(cells[35].slice(5, 7)) - 1 !== month) return cells.slice(0, 35);
  return cells;
}

export function mountTimetableCalendar(container: HTMLElement, adapter: TimetableAdapter): () => void {
  const doc = container.ownerDocument;
  const zh = adapter.zh;
  const weekdays = zh ? ["一", "二", "三", "四", "五", "六", "日"] : ["M", "T", "W", "T", "F", "S", "S"];
  const fullWeekdays = zh ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const shortWeekdays = zh ? ["日", "一", "二", "三", "四", "五", "六"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const today = localIsoDate(new Date());
  let mounted = true;
  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth();
  let selectedDate = today;
  let monthSlide: "none" | "prev" | "next" = "none";
  let holidayMode = false;
  let holidayScope = ""; // "" = all timetables
  let paintStart: string | null = null;
  let paintEnd: string | null = null;
  let paintEnable = true;
  let addOpen = false;
  let menuOpen = false;
  let swapOpen = false;
  let expandedCourse: { id: string; date: string; mode: "reschedule" | "edit" } | null = null;
  let confirmDeleteGroup: string | null = null;
  let toastTimer: number | null = null;
  let toastUndo: (() => Promise<void>) | null = null;
  let snapshot: TimetableSnapshot = { courses: [], groups: [], overrides: { holidays: [], daySwaps: [] }, overlapOpacity: 100 };

  const root = doc.createElement("section");
  root.className = "nt";

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const btn = (label: string, className = "nt-btn", onClick?: (e: MouseEvent) => void) => {
    const node = el("button", className, label);
    node.type = "button";
    if (onClick) node.onclick = onClick;
    return node;
  };

  // Persistent toast element
  const toastEl = el("div", "nt-toast");
  toastEl.hidden = true;
  toastEl.setAttribute("role", "status");
  const toastMsg = el("span");
  const toastBtn = btn(zh ? "撤销" : "Undo", "nt-btn nt-btn-ghost", () => {
    const fn = toastUndo;
    hideToast();
    if (fn) void fn().then(() => refresh()).catch(err => showToast(err instanceof Error ? err.message : String(err)));
  });
  toastEl.append(toastMsg, toastBtn);

  function hideToast() {
    if (toastTimer !== null) { window.clearTimeout(toastTimer); toastTimer = null; }
    toastUndo = null;
    toastEl.hidden = true;
  }

  function showToast(message: string, undo?: () => Promise<void>) {
    if (!mounted) return;
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastMsg.textContent = message;
    toastUndo = undo ?? null;
    toastBtn.hidden = !undo;
    toastEl.hidden = false;
    toastTimer = window.setTimeout(() => { hideToast(); }, undo ? 6000 : 3200);
  }

  function datesBetween(a: string, b: string): string[] {
    const [start, end] = a <= b ? [a, b] : [b, a];
    const out: string[] = [];
    let cur = start;
    for (let i = 0; i < 62 && cur <= end; i++) {
      out.push(cur);
      cur = addDaysIso(cur, 1);
    }
    return out;
  }

  const paintSet = () => paintStart && paintEnd ? new Set(datesBetween(paintStart, paintEnd)) : new Set<string>();

  async function importFiles(files: File[]) {
    let imported = 0;
    let firstDate = "";
    const errors: string[] = [];
    for (const file of files) {
      try {
        if (file.size > 2 * 1024 * 1024) throw Error(zh ? "文件需小于 2 MB" : "File must be under 2 MB");
        const events = parseTimetableJson(await file.text());
        if (!events.length) throw Error(zh ? "没有可导入的课程" : "No classes found");
        const mapped = events.map(e => e.recurrence ? e : {
          ...e,
          recurrence: {
            mode: "scheduled" as const,
            frequency: "weekly" as const,
            startDate: e.date,
            startTime: e.startTime!,
            durationMinutes: toMinutes(e.endTime!) - toMinutes(e.startTime!),
          },
        });
        const usedColors = new Set(snapshot.groups.map(g => g.color.toLowerCase()));
        const color = TIMETABLE_COLORS.find(c => !usedColors.has(c.toLowerCase()))
          ?? TIMETABLE_COLORS[snapshot.groups.length % TIMETABLE_COLORS.length];
        const name = file.name.replace(/\.json$/i, "").trim().slice(0, 80) || (zh ? "课表" : "Timetable");
        await adapter.importCourses(mapped, name, color);
        if (!firstDate) firstDate = mapped[0].date;
        imported++;
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (firstDate) {
      selectedDate = firstDate;
      viewYear = Number(firstDate.slice(0, 4));
      viewMonth = Number(firstDate.slice(5, 7)) - 1;
    }
    await refresh();
    if (errors.length) showToast(errors[0]);
    else if (imported) showToast(zh ? `已导入 ${imported} 套课表` : `Imported ${imported} timetable${imported > 1 ? "s" : ""}`);
  }

  function renderAddForm(): HTMLElement {
    const form = el("form", "nt-sheet-form");
    const grid = el("div", "nt-form-grid");
    const field = (label: string, input: HTMLElement, wide = false) => {
      const wrap = el("label", wide ? "nt-field nt-field-wide" : "nt-field");
      wrap.append(el("span", undefined, label), input);
      return wrap;
    };
    const titleInput = el("input");
    titleInput.type = "text";
    titleInput.required = true;
    titleInput.maxLength = 120;
    titleInput.placeholder = zh ? "课程名称" : "Course name";

    const dateInput = el("input");
    dateInput.type = "date";
    dateInput.required = true;
    dateInput.value = selectedDate;

    const repeatSelect = el("select");
    for (const [val, lbl] of [["weekly", zh ? "每周" : "Weekly"], ["biweekly", zh ? "单双周" : "Biweekly"], ["none", zh ? "单次" : "Once"]]) {
      const opt = el("option", undefined, lbl);
      opt.value = val;
      repeatSelect.append(opt);
    }

    const startInput = el("input");
    startInput.type = "time";
    startInput.required = true;
    startInput.value = "08:00";

    const endInput = el("input");
    endInput.type = "time";
    endInput.required = true;
    endInput.value = "09:40";

    const locInput = el("input");
    locInput.type = "text";
    locInput.maxLength = 120;
    locInput.placeholder = zh ? "可选" : "Optional";

    const endDateInput = el("input");
    endDateInput.type = "date";

    grid.append(
      field(zh ? "课程" : "Course", titleInput, true),
      field(zh ? "日期" : "Date", dateInput),
      field(zh ? "重复" : "Repeat", repeatSelect),
      field(zh ? "开始" : "Start", startInput),
      field(zh ? "结束" : "End", endInput),
      field(zh ? "地点" : "Location", locInput),
      field(zh ? "结束日期" : "Until", endDateInput),
    );

    let groupSelect: HTMLSelectElement | null = null;
    if (snapshot.groups.length > 0) {
      groupSelect = el("select");
      for (const g of snapshot.groups) {
        const opt = el("option", undefined, g.name || (zh ? "默认课表" : "Default"));
        opt.value = g.id;
        groupSelect.append(opt);
      }
      grid.append(field(zh ? "课表" : "Timetable", groupSelect, true));
    }

    const foot = el("div", "nt-form-foot");
    foot.append(
      btn(zh ? "取消" : "Cancel", "nt-btn", () => { addOpen = false; render(); }),
      Object.assign(btn(zh ? "添加" : "Add", "nt-btn nt-btn-primary"), { type: "submit" }),
    );
    form.append(grid, foot);

    form.onsubmit = (e) => {
      e.preventDefault();
      if (!titleInput.value.trim() || endInput.value <= startInput.value) {
        showToast(zh ? "请填写有效时间" : "Enter a valid time range");
        return;
      }
      const groupId = groupSelect?.value;
      const group = snapshot.groups.find(g => g.id === groupId);
      const color = group?.color || TIMETABLE_COLORS[0];
      void adapter.createCourse({
        title: titleInput.value.trim(),
        date: dateInput.value,
        startTime: startInput.value,
        endTime: endInput.value,
        details: locInput.value.trim(),
        repeat: repeatSelect.value as "none" | "weekly" | "biweekly",
        endDate: endDateInput.value || undefined,
        ...(group ? { timetableId: group.id, timetableName: group.name, timetableColor: color } : { timetableColor: color }),
      }).then(async () => {
        selectedDate = dateInput.value;
        viewYear = Number(selectedDate.slice(0, 4));
        viewMonth = Number(selectedDate.slice(5, 7)) - 1;
        addOpen = false;
        await refresh();
        showToast(zh ? "已添加课程" : "Class added");
      }).catch(err => showToast(err instanceof Error ? err.message : String(err)));
    };
    window.setTimeout(() => titleInput.focus(), 0);
    return form;
  }

  function renderOverflowMenu(): HTMLElement {
    const pop = el("div", "nt-popover");
    pop.onclick = e => e.stopPropagation();

    const fileLabel = el("label", "nt-menu-file", zh ? "导入 JSON" : "Import JSON");
    const input = el("input");
    input.type = "file";
    input.multiple = true;
    input.accept = ".json,application/json";
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      input.value = "";
      menuOpen = false;
      if (files.length) void importFiles(files);
      else render();
    };
    fileLabel.append(input);
    pop.append(fileLabel);

    if (snapshot.groups.length > 0) {
      const sec = el("div", "nt-menu-section");
      sec.append(el("span", "nt-menu-label", zh ? "课表" : "Timetables"));
      for (const g of snapshot.groups) {
        const row = el("div", "nt-group-row");
        const color = el("input");
        color.type = "color";
        color.value = g.color;
        color.setAttribute("aria-label", zh ? "颜色" : "Color");
        color.onchange = () => { void adapter.updateGroup(g.id, { color: color.value }).then(refresh); };

        const nameInput = el("input");
        nameInput.type = "text";
        nameInput.value = g.name || (zh ? "默认课表" : "Default");
        nameInput.maxLength = 60;
        nameInput.onkeydown = e => { if (e.key === "Enter") nameInput.blur(); };
        nameInput.onchange = () => {
          const val = nameInput.value.trim();
          if (val) void adapter.updateGroup(g.id, { name: val }).then(refresh);
        };

        const vis = btn(g.hidden ? (zh ? "显" : "Show") : (zh ? "隐" : "Hide"), "nt-btn nt-btn-ghost", () => {
          void adapter.updateGroup(g.id, { hidden: !g.hidden }).then(refresh);
        });

        const del = confirmDeleteGroup === g.id
          ? btn(zh ? "确认" : "OK", "nt-btn nt-btn-ghost nt-btn-danger", () => {
              confirmDeleteGroup = null;
              void adapter.removeGroup(g.id).then(async () => { await refresh(); showToast(zh ? "已删除课表" : "Timetable removed"); });
            })
          : btn("×", "nt-btn nt-btn-ghost nt-btn-danger", () => { confirmDeleteGroup = g.id; render(); });
        del.setAttribute("aria-label", zh ? "删除课表" : "Remove timetable");

        row.append(color, nameInput, vis, del);
        sec.append(row);
      }
      pop.append(sec);
    }

    const opSec = el("div", "nt-menu-section");
    opSec.append(el("span", "nt-menu-label", zh ? "重叠任务不透明度" : "Overlap opacity"));
    const opRow = el("div", "nt-opacity-row");
    const range = el("input");
    range.type = "range";
    range.min = "80";
    range.max = "100";
    range.step = "5";
    range.value = String(clampOpacity(snapshot.overlapOpacity));
    const out = el("output", undefined, `${range.value}%`);
    range.oninput = () => { out.textContent = `${range.value}%`; };
    range.onchange = () => { void adapter.setOverlapOpacity(clampOpacity(Number(range.value))); };
    opRow.append(range, out);
    opSec.append(opRow);
    pop.append(opSec);

    return pop;
  }

  function render() {
    if (!mounted) return;
    const prevSlide = monthSlide;
    monthSlide = "none";

    // Header
    const head = el("header", "nt-head");
    const monthNav = el("div", "nt-month-nav");
    const monthLabel = zh
      ? `${viewYear} 年 ${viewMonth + 1} 月`
      : new Date(viewYear, viewMonth, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    monthNav.append(
      btn("‹", "nt-btn nt-btn-icon", () => {
        if (viewMonth === 0) { viewYear--; viewMonth = 11; } else viewMonth--;
        monthSlide = "prev";
        render();
      }),
      el("h2", "nt-month-title", monthLabel),
      btn("›", "nt-btn nt-btn-icon", () => {
        if (viewMonth === 11) { viewYear++; viewMonth = 0; } else viewMonth++;
        monthSlide = "next";
        render();
      }),
      btn(zh ? "今天" : "Today", "nt-btn nt-btn-ghost", () => {
        const now = new Date();
        const dir = now.getFullYear() * 12 + now.getMonth() > viewYear * 12 + viewMonth ? "next"
          : now.getFullYear() * 12 + now.getMonth() < viewYear * 12 + viewMonth ? "prev" : "none";
        viewYear = now.getFullYear();
        viewMonth = now.getMonth();
        selectedDate = today;
        monthSlide = dir;
        render();
      }),
    );

    const actions = el("div", "nt-head-actions");
    const holidayBtn = btn(zh ? "放假" : "Holidays", `nt-btn${holidayMode ? " is-active" : ""}`, () => {
      holidayMode = !holidayMode;
      paintStart = paintEnd = null;
      menuOpen = false;
      swapOpen = false;
      render();
    });
    const addBtn = btn(zh ? "+ 课程" : "+ Class", "nt-btn nt-btn-primary", () => {
      addOpen = !addOpen;
      menuOpen = false;
      swapOpen = false;
      render();
    });
    const moreBtn = btn("⋯", "nt-btn nt-btn-icon", (e) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      confirmDeleteGroup = null;
      swapOpen = false;
      render();
    });
    moreBtn.setAttribute("aria-label", zh ? "更多选项" : "More options");
    actions.append(holidayBtn, addBtn, moreBtn);
    if (menuOpen) actions.append(renderOverflowMenu());
    head.append(monthNav, actions);

    // Holiday paint bar
    const holidayBar = el("div", "nt-holiday-bar");
    holidayBar.hidden = !holidayMode;
    const hbLeft = el("div", "nt-holiday-bar-left");
    hbLeft.append(el("span", undefined, zh ? "点选或拖选放假日期" : "Click or drag days off"));
    if (snapshot.groups.length >= 2) {
      const scopeSel = el("select");
      scopeSel.setAttribute("aria-label", zh ? "放假范围" : "Holiday scope");
      const allOpt = el("option", undefined, zh ? "全部课表" : "All timetables");
      allOpt.value = "";
      scopeSel.append(allOpt);
      for (const g of snapshot.groups) {
        const opt = el("option", undefined, g.name || (zh ? "默认课表" : "Default"));
        opt.value = g.id;
        scopeSel.append(opt);
      }
      scopeSel.value = holidayScope;
      scopeSel.onchange = () => { holidayScope = scopeSel.value; };
      hbLeft.append(scopeSel);
    }
    const hCount = snapshot.overrides.holidays.length;
    if (hCount > 0) hbLeft.append(el("span", "nt-pill is-holiday", zh ? `已标记 ${hCount} 天` : `${hCount} off`));
    holidayBar.append(hbLeft, btn(zh ? "完成" : "Done", "nt-btn nt-btn-primary", () => { holidayMode = false; paintStart = paintEnd = null; render(); }));

    root.replaceChildren(head, holidayBar);
    if (addOpen) root.append(renderAddForm());

    // Empty state
    if (snapshot.courses.length === 0) {
      const empty = el("div", "nt-empty");
      empty.append(el("p", undefined, zh ? "还没有课程" : "No classes yet"));
      const emptyActions = el("div", "nt-empty-actions");
      emptyActions.append(btn(zh ? "添加课程" : "Add class", "nt-btn nt-btn-primary", () => { addOpen = true; render(); }));
      const importLabel = el("label", "nt-btn", zh ? "导入 JSON" : "Import JSON");
      const importInput = el("input");
      importInput.type = "file";
      importInput.multiple = true;
      importInput.accept = ".json,application/json";
      importInput.hidden = true;
      importInput.onchange = () => {
        const files = Array.from(importInput.files ?? []);
        importInput.value = "";
        if (files.length) void importFiles(files);
      };
      importLabel.append(importInput);
      emptyActions.append(importLabel);
      empty.append(emptyActions);
      root.append(empty, toastEl);
      return;
    }

    // Overlap notice (only when actual conflicts exist)
    const overlaps = findOverlappingCourses(snapshot.courses);
    if (overlaps.length > 0) {
      const [a, b] = overlaps[0];
      root.append(el("p", "nt-alert", zh
        ? `${overlaps.length} 处课程重叠：「${a.title}」与「${b.title}」`
        : `${overlaps.length} overlap: “${a.title}” and “${b.title}”`));
    }

    // Two-column editorial canvas
    const canvas = el("div", "nt-canvas");

    // Left: month calendar
    const calWrap = el("div", "nt-cal-wrap");
    const wdRow = el("div", "nt-weekdays");
    for (const w of weekdays) wdRow.append(el("span", undefined, w));
    const grid = el("div", `nt-grid${prevSlide === "next" ? " is-next" : prevSlide === "prev" ? " is-prev" : ""}`);
    const cells = monthRange(viewYear, viewMonth);
    const previewSet = paintSet();

    for (const iso of cells) {
      const proj = projectDayCourses(snapshot.courses, snapshot.overrides, iso);
      const cellMonth = Number(iso.slice(5, 7)) - 1;
      const isOutside = cellMonth !== viewMonth;
      const isToday = iso === today;
      const isSelected = iso === selectedDate && !holidayMode;
      const isHoliday = Boolean(proj.holiday);
      const hasMoveOrSwap = Boolean(proj.daySwap) || proj.courses.some(c => c.isRescheduled);

      const cls = ["nt-cell"];
      if (isOutside) cls.push("is-outside");
      if (isToday) cls.push("is-today");
      if (isSelected) cls.push("is-selected");
      if (isHoliday) cls.push("is-holiday");
      if (previewSet.has(iso)) cls.push("is-paint-preview");

      const cell = el("button", cls.join(" "));
      cell.type = "button";
      cell.dataset.date = iso;
      cell.setAttribute("aria-label", `${iso}${isHoliday ? (zh ? " 放假" : " off") : ""}${proj.courses.length ? (zh ? ` ${proj.courses.length} 节课` : ` ${proj.courses.length} classes`) : ""}`);

      const top = el("div", "nt-cell-top");
      top.append(el("span", "nt-day-num", String(Number(iso.slice(8)))));
      if (isHoliday) top.append(el("span", "nt-cell-flag is-holiday", zh ? "休" : "OFF"));
      else if (hasMoveOrSwap) top.append(el("span", "nt-cell-flag", zh ? "调" : "M"));
      cell.append(top);

      if (proj.courses.length > 0 || (isHoliday && snapshot.courses.length > 0)) {
        const bars = el("div", "nt-bars");
        const shown = proj.courses.slice(0, 3);
        for (const item of shown) {
          const bar = el("span", "nt-bar");
          bar.style.backgroundColor = item.color;
          bars.append(bar);
        }
        if (proj.courses.length > 3) bars.append(el("span", "nt-bar-more", `+${proj.courses.length - 3}`));
        cell.append(bars);
      }

      cell.onpointerdown = (e) => {
        if (!holidayMode || e.button !== 0) return;
        e.preventDefault();
        paintStart = iso;
        paintEnd = iso;
        paintEnable = !isHoliday;
        cell.classList.add("is-paint-preview");
      };
      cell.onpointerenter = () => {
        if (!holidayMode || !paintStart) return;
        paintEnd = iso;
        const active = paintSet();
        for (const node of grid.querySelectorAll<HTMLElement>(".nt-cell")) {
          node.classList.toggle("is-paint-preview", Boolean(node.dataset.date && active.has(node.dataset.date)));
        }
      };
      cell.onclick = () => {
        if (holidayMode) return;
        selectedDate = iso;
        expandedCourse = null;
        swapOpen = false;
        if (isOutside) {
          viewYear = Number(iso.slice(0, 4));
          viewMonth = cellMonth;
        }
        render();
      };
      grid.append(cell);
    }

    calWrap.append(wdRow, grid);

    // Right: selected day detail sheet
    const dayProj = projectDayCourses(snapshot.courses, snapshot.overrides, selectedDate);
    const day = el("aside", "nt-day");
    const dayHead = el("div", "nt-day-head");
    const dayTitle = el("div", "nt-day-title");
    const m = Number(selectedDate.slice(5, 7));
    const d = Number(selectedDate.slice(8));
    dayTitle.append(el("h3", undefined, zh ? `${m} 月 ${d} 日 · ${fullWeekdays[weekdayOf(selectedDate)]}` : `${m}/${d} · ${fullWeekdays[weekdayOf(selectedDate)]}`));
    if (dayProj.holiday) dayTitle.append(el("span", "nt-pill is-holiday", zh ? "放假" : "Off"));
    else if (dayProj.daySwap) dayTitle.append(el("span", "nt-pill", zh ? `按${fullWeekdays[dayProj.daySwap.sourceWeekday]}` : `As ${shortWeekdays[dayProj.daySwap.sourceWeekday]}`));

    const dayActions = el("div", "nt-day-actions");
    const dayHolidayBtn = btn(dayProj.holiday ? (zh ? "恢复" : "Restore") : (zh ? "放假" : "Day off"), "nt-btn nt-btn-ghost", () => {
      const enable = !dayProj.holiday;
      void adapter.setHolidays([selectedDate], enable).then(async (undo) => {
        await refresh();
        showToast(enable ? (zh ? `已标记 ${m}/${d} 放假` : `Marked ${m}/${d} off`) : (zh ? `已恢复 ${m}/${d} 课表` : `Restored ${m}/${d}`), undo);
      });
    });
    const swapBtn = btn(zh ? "调休" : "Swap", "nt-btn nt-btn-ghost", (e) => {
      e.stopPropagation();
      swapOpen = !swapOpen;
      menuOpen = false;
      render();
    });
    dayActions.append(dayHolidayBtn, swapBtn);

    if (swapOpen) {
      const pop = el("div", "nt-popover");
      pop.onclick = e => e.stopPropagation();
      pop.append(el("span", "nt-menu-label", zh ? "按星期几的课表上课" : "Follow weekday schedule"));
      const swGrid = el("div", "nt-swap-grid");
      for (const wd of [1, 2, 3, 4, 5, 6, 0]) {
        const b = btn(shortWeekdays[wd], dayProj.daySwap?.sourceWeekday === wd ? "is-active" : "", () => {
          swapOpen = false;
          void adapter.setDaySwap(selectedDate, wd).then(async (undo) => {
            await refresh();
            showToast(zh ? `已设为按${fullWeekdays[wd]}上课` : `Following ${fullWeekdays[wd]}`, undo);
          });
        });
        swGrid.append(b);
      }
      pop.append(swGrid);
      if (dayProj.daySwap) {
        pop.append(btn(zh ? "恢复原课表" : "Clear swap", "nt-btn", () => {
          swapOpen = false;
          void adapter.setDaySwap(selectedDate, null).then(async (undo) => {
            await refresh();
            showToast(zh ? "已恢复原课表" : "Swap cleared", undo);
          });
        }));
      }
      dayActions.append(pop);
    }

    dayHead.append(dayTitle, dayActions);
    day.append(dayHead);

    if (dayProj.courses.length === 0) {
      day.append(el("p", "nt-day-empty", dayProj.holiday ? (zh ? "今天放假" : "Day off") : (zh ? "今天无课" : "No classes")));
    } else {
      const list = el("ul", "nt-course-list");
      for (const occ of dayProj.courses) {
        const isExpanded = expandedCourse?.id === occ.course.id && expandedCourse.date === occ.date;
        const row = el("li", `nt-course-row${isExpanded ? " is-expanded" : ""}`);
        const main = el("div", "nt-course-main");
        const stripe = el("span", "nt-course-stripe");
        stripe.style.backgroundColor = occ.color;

        const info = el("div", "nt-course-info");
        const title = el("div", "nt-course-title", occ.course.title);
        if (occ.isRescheduled || occ.swappedFromWeekday !== undefined) {
          title.append(el("span", "nt-pill", zh ? "调" : "M"));
        }
        const meta = el("div", "nt-course-meta", [
          `${occ.startTime}–${occ.endTime}`,
          ...(occ.course.details ? [occ.course.details] : []),
        ].join(" · "));
        info.append(title, meta);

        const ops = el("div", "nt-course-ops");
        ops.append(
          btn(zh ? "调课" : "Move", "nt-btn nt-btn-ghost", () => {
            expandedCourse = isExpanded && expandedCourse?.mode === "reschedule" ? null : { id: occ.course.id, date: occ.date, mode: "reschedule" };
            render();
          }),
          btn(zh ? "停这节" : "Skip", "nt-btn nt-btn-ghost", () => {
            void adapter.skipOccurrence(occ.course.id, occ.date).then(async (undo) => {
              expandedCourse = null;
              await refresh();
              showToast(zh ? `已停「${occ.course.title}」` : `Skipped “${occ.course.title}”`, undo);
            });
          }),
          btn(zh ? "编辑" : "Edit", "nt-btn nt-btn-ghost", () => {
            expandedCourse = isExpanded && expandedCourse?.mode === "edit" ? null : { id: occ.course.id, date: occ.date, mode: "edit" };
            render();
          }),
        );

        main.append(stripe, info, ops);
        row.append(main);

        if (isExpanded && expandedCourse?.mode === "reschedule") {
          const form = el("form", "nt-inline-form");
          const fgrid = el("div", "nt-form-grid");
          const mkField = (lbl: string, input: HTMLElement, wide = false) => {
            const w = el("label", wide ? "nt-field nt-field-wide" : "nt-field");
            w.append(el("span", undefined, lbl), input);
            return w;
          };
          const dIn = el("input"); dIn.type = "date"; dIn.required = true; dIn.value = occ.date;
          const sIn = el("input"); sIn.type = "time"; sIn.required = true; sIn.value = occ.startTime;
          const eIn = el("input"); eIn.type = "time"; eIn.required = true; eIn.value = occ.endTime;
          const lIn = el("input"); lIn.type = "text"; lIn.value = occ.course.details || ""; lIn.placeholder = zh ? "可选" : "Optional";
          fgrid.append(
            mkField(zh ? "日期" : "Date", dIn, true),
            mkField(zh ? "开始" : "Start", sIn),
            mkField(zh ? "结束" : "End", eIn),
            mkField(zh ? "地点" : "Location", lIn, true),
          );
          form.append(fgrid);

          let scope: "single" | "series" = "single";
          if (occ.isRecurring && occ.swappedFromWeekday === undefined) {
            const scopeWrap = el("div", "nt-scope");
            const b1 = btn(zh ? "仅本次" : "This once", "is-active", () => { scope = "single"; b1.classList.add("is-active"); b2.classList.remove("is-active"); });
            const b2 = btn(zh ? "此后每周" : "All future", "", () => { scope = "series"; b2.classList.add("is-active"); b1.classList.remove("is-active"); });
            scopeWrap.append(b1, b2);
            form.append(scopeWrap);
          }

          const foot = el("div", "nt-form-foot");
          foot.append(
            btn(zh ? "取消" : "Cancel", "nt-btn", () => { expandedCourse = null; render(); }),
            Object.assign(btn(zh ? "确定" : "Save", "nt-btn nt-btn-primary"), { type: "submit" }),
          );
          form.append(foot);
          form.onsubmit = (e) => {
            e.preventDefault();
            if (eIn.value <= sIn.value) { showToast(zh ? "结束时间需晚于开始时间" : "End must be after start"); return; }
            void adapter.rescheduleOccurrence(occ.course.id, occ.date, {
              date: dIn.value, startTime: sIn.value, endTime: eIn.value, details: lIn.value.trim(), scope,
            }).then(async (undo) => {
              expandedCourse = null;
              await refresh();
              showToast(zh ? `已调整「${occ.course.title}」` : `Moved “${occ.course.title}”`, undo);
            });
          };
          row.append(form);
        }

        if (isExpanded && expandedCourse?.mode === "edit") {
          const form = el("form", "nt-inline-form");
          const fgrid = el("div", "nt-form-grid");
          const mkField = (lbl: string, input: HTMLElement, wide = false) => {
            const w = el("label", wide ? "nt-field nt-field-wide" : "nt-field");
            w.append(el("span", undefined, lbl), input);
            return w;
          };
          const tIn = el("input"); tIn.type = "text"; tIn.required = true; tIn.value = occ.course.title;
          const sIn = el("input"); sIn.type = "time"; sIn.required = true; sIn.value = occ.startTime;
          const eIn = el("input"); eIn.type = "time"; eIn.required = true; eIn.value = occ.endTime;
          const lIn = el("input"); lIn.type = "text"; lIn.value = occ.course.details || "";
          const rIn = el("select");
          for (const [val, lbl] of [["weekly", zh ? "每周" : "Weekly"], ["biweekly", zh ? "单双周" : "Biweekly"], ["none", zh ? "单次" : "Once"]]) {
            const opt = el("option", undefined, lbl); opt.value = val; rIn.append(opt);
          }
          rIn.value = occ.course.recurrence?.frequency === "biweekly" ? "biweekly" : occ.course.recurrence?.frequency === "weekly" ? "weekly" : "none";
          fgrid.append(
            mkField(zh ? "名称" : "Title", tIn, true),
            mkField(zh ? "开始" : "Start", sIn),
            mkField(zh ? "结束" : "End", eIn),
            mkField(zh ? "地点" : "Location", lIn),
            mkField(zh ? "重复" : "Repeat", rIn),
          );
          const foot = el("div", "nt-form-foot");
          foot.append(
            btn(zh ? "删除" : "Delete", "nt-btn nt-btn-ghost nt-btn-danger", () => {
              void adapter.removeCourse(occ.course.id).then(async (undo) => {
                expandedCourse = null;
                await refresh();
                showToast(zh ? `已删除「${occ.course.title}」` : `Removed “${occ.course.title}”`, undo);
              });
            }),
            btn(zh ? "取消" : "Cancel", "nt-btn", () => { expandedCourse = null; render(); }),
            Object.assign(btn(zh ? "保存" : "Save", "nt-btn nt-btn-primary"), { type: "submit" }),
          );
          form.append(fgrid, foot);
          form.onsubmit = (e) => {
            e.preventDefault();
            if (!tIn.value.trim() || eIn.value <= sIn.value) return;
            void adapter.updateCourse(occ.course.id, {
              title: tIn.value.trim(), startTime: sIn.value, endTime: eIn.value, details: lIn.value.trim(),
              repeat: rIn.value as "none" | "weekly" | "biweekly",
            }).then(async () => {
              expandedCourse = null;
              await refresh();
              showToast(zh ? "已保存" : "Saved");
            });
          };
          row.append(form);
        }

        list.append(row);
      }
      day.append(list);
    }

    if (dayProj.skipped.length > 0 && !dayProj.holiday) {
      const sk = el("div", "nt-skipped-bar");
      sk.append(
        el("span", undefined, zh ? `已停 ${dayProj.skipped.length} 节` : `${dayProj.skipped.length} skipped`),
        btn(zh ? "全部恢复" : "Restore all", "nt-btn nt-btn-ghost", () => {
          void Promise.all(dayProj.skipped.map(c => adapter.restoreOccurrence(c.id, selectedDate))).then(async () => {
            await refresh();
            showToast(zh ? "已恢复停课" : "Restored");
          });
        }),
      );
      day.append(sk);
    }

    canvas.append(calWrap, day);
    root.append(canvas, toastEl);
  }

  async function refresh() {
    if (!mounted) return;
    snapshot = await adapter.read();
    render();
  }

  const onPointerUp = () => {
    if (!holidayMode || !paintStart || !paintEnd) return;
    const dates = datesBetween(paintStart, paintEnd);
    const enable = paintEnable;
    const scope = holidayScope ? [holidayScope] : undefined;
    paintStart = paintEnd = null;
    void adapter.setHolidays(dates, enable, scope).then(async (undo) => {
      await refresh();
      const label = dates.length === 1
        ? (enable ? (zh ? `已标记 ${dates[0].slice(5)} 放假` : `Marked ${dates[0].slice(5)} off`) : (zh ? `已恢复 ${dates[0].slice(5)}` : `Restored ${dates[0].slice(5)}`))
        : (enable ? (zh ? `已标记 ${dates.length} 天放假` : `Marked ${dates.length} days off`) : (zh ? `已恢复 ${dates.length} 天` : `Restored ${dates.length} days`));
      showToast(label, undo);
    });
  };

  const onDocClick = () => {
    if (menuOpen || swapOpen) { menuOpen = false; swapOpen = false; render(); }
  };

  const onDragOver = (e: DragEvent) => { e.preventDefault(); root.classList.add("is-dragover"); };
  const onDragLeave = (e: DragEvent) => { if (!root.contains(e.relatedTarget as Node)) root.classList.remove("is-dragover"); };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    root.classList.remove("is-dragover");
    const files = Array.from(e.dataTransfer?.files ?? []).filter(f => /\.json$/i.test(f.name) || f.type === "application/json");
    if (files.length) void importFiles(files);
  };

  root.addEventListener("dragover", onDragOver);
  root.addEventListener("dragleave", onDragLeave);
  root.addEventListener("drop", onDrop);
  doc.addEventListener("pointerup", onPointerUp);
  doc.addEventListener("click", onDocClick);

  container.append(root);
  const unsubscribe = adapter.subscribe(() => { void refresh(); });
  void refresh();

  return () => {
    mounted = false;
    hideToast();
    unsubscribe();
    root.removeEventListener("dragover", onDragOver);
    root.removeEventListener("dragleave", onDragLeave);
    root.removeEventListener("drop", onDrop);
    doc.removeEventListener("pointerup", onPointerUp);
    doc.removeEventListener("click", onDocClick);
    container.replaceChildren();
  };
}
