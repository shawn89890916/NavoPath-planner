import type { PluginContextV2, PluginModuleV2, V2CourseEvent, V2TimetableOverrides } from "../../integrations/navopath-plugin-api/v2";
import {
  addDaysIso,
  findOverlappingCourses,
  groupTimetables,
  localIsoDate,
  parseTimetableJson,
  projectDayCourses,
  TIMETABLE_COLORS,
  toMinutes,
  weekdayOf,
} from "./parser";
import TIMETABLE_CSS from "./styles.css?raw";

const clampOpacity = (v: number) => Number.isFinite(v) ? Math.round(Math.max(80, Math.min(100, v)) / 5) * 5 : 100;

function monthRange(year: number, month: number): string[] {
  const first = new Date(year, month, 1);
  const start = addDaysIso(localIsoDate(first), -((first.getDay() + 6) % 7));
  const cells: string[] = [];
  for (let i = 0; i < 42; i++) cells.push(addDaysIso(start, i));
  return Number(cells[35].slice(5, 7)) - 1 !== month ? cells.slice(0, 35) : cells;
}

function datesBetween(a: string, b: string): string[] {
  const [start, end] = a <= b ? [a, b] : [b, a];
  const out: string[] = [];
  let cur = start;
  for (let i = 0; i < 62 && cur <= end; i++) { out.push(cur); cur = addDaysIso(cur, 1); }
  return out;
}

function mountV2Calendar(ctx: PluginContextV2, container: HTMLElement): () => void {
  const doc = container.ownerDocument;
  const zh = ctx.language === "zh";
  const weekdays = zh ? ["一", "二", "三", "四", "五", "六", "日"] : ["M", "T", "W", "T", "F", "S", "S"];
  const fullWeekdays = zh ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const shortWeekdays = zh ? ["日", "一", "二", "三", "四", "五", "六"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const today = localIsoDate(new Date());

  let mounted = true;
  const isCurrent = () => mounted && !ctx.signal.aborted;
  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth();
  let selectedDate = today;
  let monthSlide: "none" | "prev" | "next" = "none";
  let holidayMode = false;
  let holidayScope = "";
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
  let courses: V2CourseEvent[] = [];
  let overrides: V2TimetableOverrides = { holidays: [], daySwaps: [] };
  let overlapOpacity = 100;

  const style = doc.createElement("style");
  style.textContent = TIMETABLE_CSS;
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

  const toastEl = el("div", "nt-toast");
  toastEl.hidden = true;
  toastEl.setAttribute("role", "status");
  const toastMsg = el("span");
  const toastBtn = btn(zh ? "撤销" : "Undo", "nt-btn nt-btn-ghost", () => {
    const fn = toastUndo;
    hideToast();
    if (fn) void fn().then(refresh).catch(err => showToast(err instanceof Error ? err.message : String(err)));
  });
  toastEl.append(toastMsg, toastBtn);

  function hideToast() {
    if (toastTimer !== null) { window.clearTimeout(toastTimer); toastTimer = null; }
    toastUndo = null;
    toastEl.hidden = true;
  }
  function showToast(message: string, undo?: () => Promise<void>) {
    if (!isCurrent()) return;
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastMsg.textContent = message;
    toastUndo = undo ?? null;
    toastBtn.hidden = !undo;
    toastEl.hidden = false;
    toastTimer = window.setTimeout(hideToast, undo ? 6000 : 3200);
  }

  async function importFiles(files: File[]) {
    let imported = 0;
    let firstDate = "";
    const errors: string[] = [];
    for (const file of files) {
      if (!isCurrent()) return;
      try {
        if (file.size > 2 * 1024 * 1024) throw Error(zh ? "文件需小于 2 MB" : "File must be under 2 MB");
        const parsed = parseTimetableJson(await file.text());
        if (!parsed.length) throw Error(zh ? "没有可导入的课程" : "No classes found");
        const mapped = parsed.map(e => e.recurrence ? e : {
          ...e,
          recurrence: {
            mode: "scheduled" as const,
            frequency: "weekly" as const,
            startDate: e.date,
            startTime: e.startTime,
            durationMinutes: toMinutes(e.endTime) - toMinutes(e.startTime),
          },
        });
        const existingGroups = groupTimetables(await ctx.calendar.courses.list());
        const used = new Set(existingGroups.map(g => g.color.toLowerCase()));
        const color = TIMETABLE_COLORS.find(c => !used.has(c.toLowerCase())) ?? TIMETABLE_COLORS[existingGroups.length % TIMETABLE_COLORS.length];
        await ctx.calendar.courses.merge(mapped, {
          id: crypto.randomUUID(),
          name: file.name.replace(/\.json$/i, "").trim().slice(0, 80) || (zh ? "课表" : "Timetable"),
          color,
        });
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

  function render() {
    if (!isCurrent()) return;
    const prevSlide = monthSlide;
    monthSlide = "none";
    const groups = groupTimetables(courses);

    const head = el("header", "nt-head");
    const monthNav = el("div", "nt-month-nav");
    const monthLabel = zh ? `${viewYear} 年 ${viewMonth + 1} 月` : new Date(viewYear, viewMonth, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    monthNav.append(
      btn("‹", "nt-btn nt-btn-icon", () => { if (viewMonth === 0) { viewYear--; viewMonth = 11; } else viewMonth--; monthSlide = "prev"; render(); }),
      el("h2", "nt-month-title", monthLabel),
      btn("›", "nt-btn nt-btn-icon", () => { if (viewMonth === 11) { viewYear++; viewMonth = 0; } else viewMonth++; monthSlide = "next"; render(); }),
      btn(zh ? "今天" : "Today", "nt-btn nt-btn-ghost", () => {
        const now = new Date();
        viewYear = now.getFullYear(); viewMonth = now.getMonth(); selectedDate = today; render();
      }),
    );

    const actions = el("div", "nt-head-actions");
    actions.append(
      btn(zh ? "放假" : "Holidays", `nt-btn${holidayMode ? " is-active" : ""}`, () => { holidayMode = !holidayMode; paintStart = paintEnd = null; menuOpen = false; swapOpen = false; render(); }),
      btn(zh ? "+ 课程" : "+ Class", "nt-btn nt-btn-primary", () => { addOpen = !addOpen; menuOpen = false; swapOpen = false; render(); }),
      Object.assign(btn("⋯", "nt-btn nt-btn-icon", (e) => { e.stopPropagation(); menuOpen = !menuOpen; confirmDeleteGroup = null; swapOpen = false; render(); }), { title: zh ? "更多" : "More" }),
    );
    if (menuOpen) {
      const pop = el("div", "nt-popover");
      pop.onclick = e => e.stopPropagation();
      const fileLabel = el("label", "nt-menu-file", zh ? "导入 JSON" : "Import JSON");
      const input = el("input"); input.type = "file"; input.multiple = true; input.accept = ".json,application/json";
      input.onchange = () => { const files = Array.from(input.files ?? []); input.value = ""; menuOpen = false; if (files.length) void importFiles(files); else render(); };
      fileLabel.append(input);
      pop.append(fileLabel);
      if (groups.length > 0) {
        const sec = el("div", "nt-menu-section");
        sec.append(el("span", "nt-menu-label", zh ? "课表" : "Timetables"));
        for (const g of groups) {
          const row = el("div", "nt-group-row");
          const color = el("input"); color.type = "color"; color.value = g.color;
          color.onchange = () => { void ctx.calendar.courses.updateGroup(g.id, { color: color.value }).then(refresh); };
          const nameIn = el("input"); nameIn.type = "text"; nameIn.value = g.name || (zh ? "默认课表" : "Default");
          nameIn.onchange = () => { const val = nameIn.value.trim(); if (val) void ctx.calendar.courses.updateGroup(g.id, { name: val }).then(refresh); };
          const vis = btn(g.hidden ? (zh ? "显" : "Show") : (zh ? "隐" : "Hide"), "nt-btn nt-btn-ghost", () => { void ctx.calendar.courses.updateGroup(g.id, { hidden: !g.hidden }).then(refresh); });
          const del = confirmDeleteGroup === g.id
            ? btn(zh ? "确认" : "OK", "nt-btn nt-btn-ghost nt-btn-danger", () => { confirmDeleteGroup = null; void ctx.calendar.courses.removeGroup(g.id).then(refresh); })
            : btn("×", "nt-btn nt-btn-ghost nt-btn-danger", () => { confirmDeleteGroup = g.id; render(); });
          row.append(color, nameIn, vis, del);
          sec.append(row);
        }
        pop.append(sec);
      }
      const opSec = el("div", "nt-menu-section");
      opSec.append(el("span", "nt-menu-label", zh ? "重叠任务不透明度" : "Overlap opacity"));
      const opRow = el("div", "nt-opacity-row");
      const range = el("input"); range.type = "range"; range.min = "80"; range.max = "100"; range.step = "5"; range.value = String(clampOpacity(overlapOpacity));
      const out = el("output", undefined, `${range.value}%`);
      range.oninput = () => { out.textContent = `${range.value}%`; };
      range.onchange = () => { overlapOpacity = clampOpacity(Number(range.value)); void ctx.settings.write("overlapTaskOpacity", overlapOpacity); };
      opRow.append(range, out); opSec.append(opRow); pop.append(opSec);
      actions.append(pop);
    }
    head.append(monthNav, actions);

    const holidayBar = el("div", "nt-holiday-bar");
    holidayBar.hidden = !holidayMode;
    const hbLeft = el("div", "nt-holiday-bar-left");
    hbLeft.append(el("span", undefined, zh ? "点选或拖选放假日期" : "Click or drag days off"));
    if (groups.length >= 2) {
      const sel = el("select");
      const allOpt = el("option", undefined, zh ? "全部课表" : "All timetables"); allOpt.value = ""; sel.append(allOpt);
      for (const g of groups) { const o = el("option", undefined, g.name || (zh ? "默认课表" : "Default")); o.value = g.id; sel.append(o); }
      sel.value = holidayScope; sel.onchange = () => { holidayScope = sel.value; };
      hbLeft.append(sel);
    }
    if (overrides.holidays.length > 0) hbLeft.append(el("span", "nt-pill is-holiday", zh ? `已标记 ${overrides.holidays.length} 天` : `${overrides.holidays.length} off`));
    holidayBar.append(hbLeft, btn(zh ? "完成" : "Done", "nt-btn nt-btn-primary", () => { holidayMode = false; paintStart = paintEnd = null; render(); }));

    root.replaceChildren(head, holidayBar);

    if (addOpen) {
      const form = el("form", "nt-sheet-form");
      const fgrid = el("div", "nt-form-grid");
      const mk = (lbl: string, input: HTMLElement, wide = false) => { const w = el("label", wide ? "nt-field nt-field-wide" : "nt-field"); w.append(el("span", undefined, lbl), input); return w; };
      const tIn = el("input"); tIn.type = "text"; tIn.required = true; tIn.placeholder = zh ? "课程名称" : "Course name";
      const dIn = el("input"); dIn.type = "date"; dIn.required = true; dIn.value = selectedDate;
      const rIn = el("select");
      for (const [v, l] of [["weekly", zh ? "每周" : "Weekly"], ["biweekly", zh ? "单双周" : "Biweekly"], ["none", zh ? "单次" : "Once"]]) { const o = el("option", undefined, l); o.value = v; rIn.append(o); }
      const sIn = el("input"); sIn.type = "time"; sIn.required = true; sIn.value = "08:00";
      const eIn = el("input"); eIn.type = "time"; eIn.required = true; eIn.value = "09:40";
      const lIn = el("input"); lIn.type = "text"; lIn.placeholder = zh ? "可选" : "Optional";
      fgrid.append(mk(zh ? "课程" : "Course", tIn, true), mk(zh ? "日期" : "Date", dIn), mk(zh ? "重复" : "Repeat", rIn), mk(zh ? "开始" : "Start", sIn), mk(zh ? "结束" : "End", eIn), mk(zh ? "地点" : "Location", lIn, true));
      const foot = el("div", "nt-form-foot");
      foot.append(btn(zh ? "取消" : "Cancel", "nt-btn", () => { addOpen = false; render(); }), Object.assign(btn(zh ? "添加" : "Add", "nt-btn nt-btn-primary"), { type: "submit" }));
      form.append(fgrid, foot);
      form.onsubmit = e => {
        e.preventDefault();
        if (!tIn.value.trim() || eIn.value <= sIn.value) return;
        const g = groups[0];
        const repeat = rIn.value as "none" | "weekly" | "biweekly";
        const course: V2CourseEvent = {
          id: `course_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`,
          title: tIn.value.trim(), date: dIn.value, startTime: sIn.value, endTime: eIn.value,
          ...(lIn.value.trim() ? { details: lIn.value.trim() } : {}),
          ...(repeat !== "none" ? { recurrence: { mode: "scheduled", frequency: repeat, startDate: dIn.value, startTime: sIn.value, durationMinutes: toMinutes(eIn.value) - toMinutes(sIn.value) } } : {}),
        };
        void ctx.calendar.courses.merge([course], g ? { id: g.id, name: g.name || (zh ? "课表" : "Timetable"), color: g.color } : undefined).then(async () => {
          selectedDate = dIn.value; addOpen = false; await refresh(); showToast(zh ? "已添加课程" : "Class added");
        });
      };
      root.append(form);
    }

    if (courses.length === 0) {
      const empty = el("div", "nt-empty");
      empty.append(el("p", undefined, zh ? "还没有课程" : "No classes yet"));
      const ea = el("div", "nt-empty-actions");
      ea.append(btn(zh ? "添加课程" : "Add class", "nt-btn nt-btn-primary", () => { addOpen = true; render(); }));
      const il = el("label", "nt-btn", zh ? "导入 JSON" : "Import JSON");
      const ii = el("input"); ii.type = "file"; ii.multiple = true; ii.accept = ".json,application/json"; ii.hidden = true;
      ii.onchange = () => { const files = Array.from(ii.files ?? []); ii.value = ""; if (files.length) void importFiles(files); };
      il.append(ii); ea.append(il); empty.append(ea);
      root.append(empty, toastEl);
      return;
    }

    const overlaps = findOverlappingCourses(courses);
    if (overlaps.length > 0) root.append(el("p", "nt-alert", zh ? `${overlaps.length} 处课程重叠` : `${overlaps.length} overlap(s)`));

    const canvas = el("div", "nt-canvas");
    const calWrap = el("div", "nt-cal-wrap");
    const wdRow = el("div", "nt-weekdays");
    for (const w of weekdays) wdRow.append(el("span", undefined, w));
    const grid = el("div", `nt-grid${prevSlide === "next" ? " is-next" : prevSlide === "prev" ? " is-prev" : ""}`);
    const pSet = paintStart && paintEnd ? new Set(datesBetween(paintStart, paintEnd)) : new Set<string>();

    for (const iso of monthRange(viewYear, viewMonth)) {
      const proj = projectDayCourses(courses, overrides, iso);
      const cellMonth = Number(iso.slice(5, 7)) - 1;
      const isOutside = cellMonth !== viewMonth;
      const isHoliday = Boolean(proj.holiday);
      const hasFlag = Boolean(proj.daySwap) || proj.courses.some(c => c.isRescheduled);
      const cls = ["nt-cell", isOutside && "is-outside", iso === today && "is-today", iso === selectedDate && !holidayMode && "is-selected", isHoliday && "is-holiday", pSet.has(iso) && "is-paint-preview"].filter(Boolean).join(" ");
      const cell = el("button", cls); cell.type = "button"; cell.dataset.date = iso;
      const top = el("div", "nt-cell-top");
      top.append(el("span", "nt-day-num", String(Number(iso.slice(8)))));
      if (isHoliday) top.append(el("span", "nt-cell-flag is-holiday", zh ? "休" : "OFF"));
      else if (hasFlag) top.append(el("span", "nt-cell-flag", zh ? "调" : "M"));
      cell.append(top);
      if (proj.courses.length > 0 || isHoliday) {
        const bars = el("div", "nt-bars");
        for (const item of proj.courses.slice(0, 3)) { const b = el("span", "nt-bar"); b.style.backgroundColor = item.color; bars.append(b); }
        if (proj.courses.length > 3) bars.append(el("span", "nt-bar-more", `+${proj.courses.length - 3}`));
        cell.append(bars);
      }
      cell.onpointerdown = e => { if (!holidayMode || e.button !== 0) return; e.preventDefault(); paintStart = paintEnd = iso; paintEnable = !isHoliday; cell.classList.add("is-paint-preview"); };
      cell.onpointerenter = () => { if (!holidayMode || !paintStart) return; paintEnd = iso; const s = new Set(datesBetween(paintStart, paintEnd)); for (const n of grid.querySelectorAll<HTMLElement>(".nt-cell")) n.classList.toggle("is-paint-preview", Boolean(n.dataset.date && s.has(n.dataset.date))); };
      cell.onclick = () => { if (holidayMode) return; selectedDate = iso; expandedCourse = null; swapOpen = false; if (isOutside) { viewYear = Number(iso.slice(0, 4)); viewMonth = cellMonth; } render(); };
      grid.append(cell);
    }
    calWrap.append(wdRow, grid);

    const dayProj = projectDayCourses(courses, overrides, selectedDate);
    const day = el("aside", "nt-day");
    const dayHead = el("div", "nt-day-head");
    const m = Number(selectedDate.slice(5, 7)), d = Number(selectedDate.slice(8));
    const dt = el("div", "nt-day-title");
    dt.append(el("h3", undefined, zh ? `${m} 月 ${d} 日 · ${fullWeekdays[weekdayOf(selectedDate)]}` : `${m}/${d} · ${fullWeekdays[weekdayOf(selectedDate)]}`));
    if (dayProj.holiday) dt.append(el("span", "nt-pill is-holiday", zh ? "放假" : "Off"));
    else if (dayProj.daySwap) dt.append(el("span", "nt-pill", zh ? `按${fullWeekdays[dayProj.daySwap.sourceWeekday]}` : `As ${shortWeekdays[dayProj.daySwap.sourceWeekday]}`));
    const da = el("div", "nt-day-actions");
    da.append(
      btn(dayProj.holiday ? (zh ? "恢复" : "Restore") : (zh ? "放假" : "Day off"), "nt-btn nt-btn-ghost", () => {
        const enable = !dayProj.holiday;
        void ctx.calendar.courses.setHolidays([selectedDate], enable).then(async () => {
          await refresh();
          showToast(enable ? (zh ? `已标记 ${m}/${d} 放假` : `Marked ${m}/${d} off`) : (zh ? `已恢复 ${m}/${d}` : `Restored ${m}/${d}`), async () => { await ctx.calendar.courses.setHolidays([selectedDate], !enable); });
        });
      }),
      btn(zh ? "调休" : "Swap", "nt-btn nt-btn-ghost", e => { e.stopPropagation(); swapOpen = !swapOpen; menuOpen = false; render(); }),
    );
    if (swapOpen) {
      const pop = el("div", "nt-popover"); pop.onclick = e => e.stopPropagation();
      pop.append(el("span", "nt-menu-label", zh ? "按星期几上课" : "Follow weekday"));
      const swGrid = el("div", "nt-swap-grid");
      const prevWd = dayProj.daySwap?.sourceWeekday ?? null;
      for (const wd of [1, 2, 3, 4, 5, 6, 0]) {
        swGrid.append(btn(shortWeekdays[wd], prevWd === wd ? "is-active" : "", () => {
          swapOpen = false;
          void ctx.calendar.courses.setDaySwap(selectedDate, wd).then(async () => {
            await refresh();
            showToast(zh ? `已设为按${fullWeekdays[wd]}上课` : `Following ${fullWeekdays[wd]}`, async () => { await ctx.calendar.courses.setDaySwap(selectedDate, prevWd); });
          });
        }));
      }
      pop.append(swGrid);
      if (dayProj.daySwap) pop.append(btn(zh ? "恢复原课表" : "Clear swap", "nt-btn", () => {
        swapOpen = false;
        void ctx.calendar.courses.setDaySwap(selectedDate, null).then(async () => {
          await refresh();
          showToast(zh ? "已恢复原课表" : "Swap cleared", async () => { await ctx.calendar.courses.setDaySwap(selectedDate, prevWd); });
        });
      }));
      da.append(pop);
    }
    dayHead.append(dt, da); day.append(dayHead);

    if (dayProj.courses.length === 0) {
      day.append(el("p", "nt-day-empty", dayProj.holiday ? (zh ? "今天放假" : "Day off") : (zh ? "今天无课" : "No classes")));
    } else {
      const list = el("ul", "nt-course-list");
      for (const occ of dayProj.courses) {
        const isExp = expandedCourse?.id === occ.course.id && expandedCourse.date === occ.date;
        const row = el("li", `nt-course-row${isExp ? " is-expanded" : ""}`);
        const main = el("div", "nt-course-main");
        const stripe = el("span", "nt-course-stripe"); stripe.style.backgroundColor = occ.color;
        const info = el("div", "nt-course-info");
        const title = el("div", "nt-course-title", occ.course.title);
        if (occ.isRescheduled || occ.swappedFromWeekday !== undefined) title.append(el("span", "nt-pill", zh ? "调" : "M"));
        info.append(title, el("div", "nt-course-meta", [`${occ.startTime}–${occ.endTime}`, ...(occ.course.details ? [occ.course.details] : [])].join(" · ")));
        const ops = el("div", "nt-course-ops");
        ops.append(
          btn(zh ? "调课" : "Move", "nt-btn nt-btn-ghost", () => { expandedCourse = isExp && expandedCourse?.mode === "reschedule" ? null : { id: occ.course.id, date: occ.date, mode: "reschedule" }; render(); }),
          btn(zh ? "停这节" : "Skip", "nt-btn nt-btn-ghost", () => {
            void ctx.calendar.courses.skipOccurrence(occ.course.id, occ.date).then(async () => {
              expandedCourse = null; await refresh();
              showToast(zh ? `已停「${occ.course.title}」` : `Skipped “${occ.course.title}”`, occ.isRecurring ? async () => { await ctx.calendar.courses.restoreOccurrence(occ.course.id, occ.date); } : undefined);
            });
          }),
          btn(zh ? "编辑" : "Edit", "nt-btn nt-btn-ghost", () => { expandedCourse = isExp && expandedCourse?.mode === "edit" ? null : { id: occ.course.id, date: occ.date, mode: "edit" }; render(); }),
        );
        main.append(stripe, info, ops); row.append(main);
        if (isExp && expandedCourse?.mode === "reschedule") {
          const form = el("form", "nt-inline-form");
          const fg = el("div", "nt-form-grid");
          const mk = (l: string, i: HTMLElement, w = false) => { const x = el("label", w ? "nt-field nt-field-wide" : "nt-field"); x.append(el("span", undefined, l), i); return x; };
          const dIn = el("input"); dIn.type = "date"; dIn.required = true; dIn.value = occ.date;
          const sIn = el("input"); sIn.type = "time"; sIn.required = true; sIn.value = occ.startTime;
          const eIn = el("input"); eIn.type = "time"; eIn.required = true; eIn.value = occ.endTime;
          const lIn = el("input"); lIn.type = "text"; lIn.value = occ.course.details || "";
          fg.append(mk(zh ? "日期" : "Date", dIn, true), mk(zh ? "开始" : "Start", sIn), mk(zh ? "结束" : "End", eIn), mk(zh ? "地点" : "Location", lIn, true));
          form.append(fg);
          let scope: "single" | "series" = "single";
          if (occ.isRecurring && occ.swappedFromWeekday === undefined) {
            const sw = el("div", "nt-scope");
            const b1 = btn(zh ? "仅本次" : "This once", "is-active", () => { scope = "single"; b1.classList.add("is-active"); b2.classList.remove("is-active"); });
            const b2 = btn(zh ? "此后每周" : "All future", "", () => { scope = "series"; b2.classList.add("is-active"); b1.classList.remove("is-active"); });
            sw.append(b1, b2); form.append(sw);
          }
          const foot = el("div", "nt-form-foot");
          foot.append(btn(zh ? "取消" : "Cancel", "nt-btn", () => { expandedCourse = null; render(); }), Object.assign(btn(zh ? "确定" : "Save", "nt-btn nt-btn-primary"), { type: "submit" }));
          form.append(foot);
          form.onsubmit = e => {
            e.preventDefault();
            if (eIn.value <= sIn.value) return;
            void ctx.calendar.courses.rescheduleOccurrence(occ.course.id, occ.date, { date: dIn.value, startTime: sIn.value, endTime: eIn.value, details: lIn.value.trim(), scope }).then(async () => {
              expandedCourse = null; await refresh();
              showToast(zh ? `已调整「${occ.course.title}」` : `Moved “${occ.course.title}”`, scope === "single" ? async () => { await ctx.calendar.courses.restoreOccurrence(occ.course.id, occ.date); } : undefined);
            });
          };
          row.append(form);
        }
        if (isExp && expandedCourse?.mode === "edit") {
          const form = el("form", "nt-inline-form");
          const fg = el("div", "nt-form-grid");
          const mk = (l: string, i: HTMLElement, w = false) => { const x = el("label", w ? "nt-field nt-field-wide" : "nt-field"); x.append(el("span", undefined, l), i); return x; };
          const tIn = el("input"); tIn.type = "text"; tIn.required = true; tIn.value = occ.course.title;
          const sIn = el("input"); sIn.type = "time"; sIn.required = true; sIn.value = occ.startTime;
          const eIn = el("input"); eIn.type = "time"; eIn.required = true; eIn.value = occ.endTime;
          const lIn = el("input"); lIn.type = "text"; lIn.value = occ.course.details || "";
          fg.append(mk(zh ? "名称" : "Title", tIn, true), mk(zh ? "开始" : "Start", sIn), mk(zh ? "结束" : "End", eIn), mk(zh ? "地点" : "Location", lIn, true));
          const foot = el("div", "nt-form-foot");
          foot.append(
            btn(zh ? "删除" : "Delete", "nt-btn nt-btn-ghost nt-btn-danger", () => { void ctx.calendar.courses.removeCourse(occ.course.id).then(async () => { expandedCourse = null; await refresh(); showToast(zh ? "已删除" : "Removed"); }); }),
            btn(zh ? "取消" : "Cancel", "nt-btn", () => { expandedCourse = null; render(); }),
            Object.assign(btn(zh ? "保存" : "Save", "nt-btn nt-btn-primary"), { type: "submit" }),
          );
          form.append(fg, foot);
          form.onsubmit = e => {
            e.preventDefault();
            if (!tIn.value.trim() || eIn.value <= sIn.value) return;
            void ctx.calendar.courses.updateCourse(occ.course.id, { title: tIn.value.trim(), startTime: sIn.value, endTime: eIn.value, details: lIn.value.trim() }).then(async () => { expandedCourse = null; await refresh(); showToast(zh ? "已保存" : "Saved"); });
          };
          row.append(form);
        }
        list.append(row);
      }
      day.append(list);
    }

    if (dayProj.skipped.length > 0 && !dayProj.holiday) {
      const sk = el("div", "nt-skipped-bar");
      sk.append(el("span", undefined, zh ? `已停 ${dayProj.skipped.length} 节` : `${dayProj.skipped.length} skipped`), btn(zh ? "全部恢复" : "Restore all", "nt-btn nt-btn-ghost", () => {
        void Promise.all(dayProj.skipped.map(c => ctx.calendar.courses.restoreOccurrence(c.id, selectedDate))).then(async () => { await refresh(); showToast(zh ? "已恢复" : "Restored"); });
      }));
      day.append(sk);
    }

    canvas.append(calWrap, day);
    root.append(canvas, toastEl);
  }

  async function refresh() {
    if (!isCurrent()) return;
    const [nextCourses, nextOverrides, nextOp] = await Promise.all([
      ctx.calendar.courses.list(),
      ctx.calendar.courses.getOverrides(),
      ctx.settings.read("overlapTaskOpacity").catch(() => 100),
    ]);
    if (!isCurrent()) return;
    courses = [...nextCourses];
    overrides = nextOverrides;
    overlapOpacity = Number.isFinite(Number(nextOp)) ? Number(nextOp) : 100;
    render();
  }

  const onPointerUp = () => {
    if (!holidayMode || !paintStart || !paintEnd) return;
    const dates = datesBetween(paintStart, paintEnd);
    const enable = paintEnable;
    const scope = holidayScope ? { timetableIds: [holidayScope] } : undefined;
    paintStart = paintEnd = null;
    void ctx.calendar.courses.setHolidays(dates, enable, scope).then(async () => {
      await refresh();
      showToast(enable ? (zh ? `已标记 ${dates.length} 天放假` : `Marked ${dates.length} day(s) off`) : (zh ? `已恢复 ${dates.length} 天` : `Restored ${dates.length} day(s)`), async () => {
        await ctx.calendar.courses.setHolidays(dates, !enable, scope);
      });
    });
  };
  const onDocClick = () => { if (menuOpen || swapOpen) { menuOpen = swapOpen = false; render(); } };
  const onDragOver = (e: DragEvent) => { e.preventDefault(); root.classList.add("is-dragover"); };
  const onDragLeave = (e: DragEvent) => { if (!root.contains(e.relatedTarget as Node)) root.classList.remove("is-dragover"); };
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); root.classList.remove("is-dragover");
    const files = Array.from(e.dataTransfer?.files ?? []).filter(f => /\.json$/i.test(f.name) || f.type === "application/json");
    if (files.length) void importFiles(files);
  };

  root.addEventListener("dragover", onDragOver);
  root.addEventListener("dragleave", onDragLeave);
  root.addEventListener("drop", onDrop);
  doc.addEventListener("pointerup", onPointerUp);
  doc.addEventListener("click", onDocClick);
  container.append(style, root);
  const off = ctx.calendar.courses.subscribe(() => { void refresh(); });
  void refresh();

  return () => {
    mounted = false;
    hideToast();
    void off();
    root.removeEventListener("dragover", onDragOver);
    root.removeEventListener("dragleave", onDragLeave);
    root.removeEventListener("drop", onDrop);
    doc.removeEventListener("pointerup", onPointerUp);
    doc.removeEventListener("click", onDocClick);
    container.replaceChildren();
  };
}

const plugin: PluginModuleV2 = {
  onload(ctx: PluginContextV2) {
    const zh = ctx.language === "zh";
    const name = zh ? "课表" : "Class timetable";
    ctx.calendar.registerBackground(event => event.fixedCourse === true && !event.timetableHidden);
    ctx.ui.registerWorkspacePage({ id: "class-timetable", name, mount: (container) => mountV2Calendar(ctx, container) });
    ctx.ui.registerSettingsPage({ id: "class-timetable-settings", name, mount: (container) => mountV2Calendar(ctx, container) });
  },
};

export default plugin;
