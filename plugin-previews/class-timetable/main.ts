import type { PluginContextV2, PluginModuleV2 } from "../../integrations/navopath-plugin-api/v2";
import { findOverlappingCourses, groupTimetables, parseTimetableJson, TIMETABLE_COLORS } from "./parser";

const TIMETABLE_CSS = `
.navopath-class-timetable { color: var(--text-main); min-width: 0; display: grid; gap: 16px; }
.navopath-class-timetable-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--paper-rule, var(--border-soft)); }
.navopath-class-timetable-head h2 { margin: 0; font: 600 20px/1.25 var(--paper-display, var(--font-display, inherit)); }
.navopath-class-timetable-count { flex: none; padding: 4px 9px; border: 1px solid var(--paper-rule, var(--border-soft)); border-radius: var(--radius-control, 8px); color: var(--text-muted); font: 600 11px/1.2 var(--paper-mono, monospace); }
.navopath-class-timetable-controls { display: grid; gap: 10px; padding: 14px; border: 1px solid var(--paper-rule, var(--border-soft)); border-radius: var(--radius-card, 12px); background: var(--surface-raised, var(--surface-main)); }
.navopath-class-timetable-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.navopath-class-timetable-file { position: relative; display: inline-flex; align-items: center; min-height: 36px; padding: 0 12px; border: 1px solid var(--paper-rule-strong, var(--border-soft)); border-radius: var(--radius-control, 8px); color: var(--text-main); background: var(--surface-card, var(--surface-main)); font-size: 13px; font-weight: 600; cursor: pointer; }
.navopath-class-timetable-file input[type="file"] { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.navopath-class-timetable-toggle { display: inline-flex; align-items: center; gap: 7px; color: var(--text-main); font-size: 13px; cursor: pointer; }
.navopath-class-timetable-clear { margin-left: auto; min-height: 34px; padding: 0 10px; border: 1px solid var(--paper-rule, var(--border-soft)); border-radius: var(--radius-control, 8px); color: var(--text-muted); background: transparent; font-size: 12px; font-weight: 600; cursor: pointer; }
.navopath-class-timetable-hint { margin: 0; color: var(--text-muted); font: 12px/1.5 var(--paper-mono, monospace); }
.navopath-class-timetable-status { margin: 0; color: var(--accent-active); font-size: 13px; line-height: 1.45; }
.navopath-class-timetable-status:empty { display: none; }
.navopath-class-timetable-groups { display: grid; gap: 8px; }
.navopath-class-timetable-group { min-width: 0; border: 1px solid var(--paper-rule, var(--border-soft)); border-radius: var(--radius-control, 8px); padding: 8px 10px; }
.navopath-class-timetable-group summary { min-height: 30px; cursor: pointer; overflow-wrap: anywhere; }
.navopath-class-timetable-group summary > span { margin-inline-start: 7px; }
.navopath-class-timetable-swatch { display: inline-block; width: 12px; height: 12px; border: 1px solid var(--paper-rule-strong, var(--border-soft)); border-radius: 50%; vertical-align: -1px; }
.navopath-class-timetable-group-options { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-block: 8px; }
.navopath-class-timetable-group-options input:is([type="text"], [type="color"]) { box-sizing: border-box; min-height: 34px; min-width: 0; border: 1px solid var(--paper-rule, var(--border-soft)); border-radius: var(--radius-control, 8px); color: var(--text-main); background: var(--surface-card, var(--surface-main)); }
.navopath-class-timetable-group-options input[type="text"] { flex: 1 1 120px; padding-inline: 8px; }
.navopath-class-timetable-list { display: grid; list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--paper-rule, var(--border-soft)); }
.navopath-class-timetable-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 2px; border-bottom: 1px solid var(--paper-rule, var(--border-soft)); min-width: 0; }
.navopath-class-timetable-item-main { display: grid; gap: 3px; min-width: 0; }
.navopath-class-timetable-item-title { font-size: 14px; font-weight: 600; color: var(--text-main); overflow-wrap: anywhere; }
.navopath-class-timetable-item-meta { display: flex; flex-wrap: wrap; gap: 8px; color: var(--text-muted); font: 12px/1.4 var(--paper-mono, monospace); }
.navopath-class-timetable-remove { flex: none; min-height: 30px; padding: 0 8px; border: 1px solid var(--paper-rule-strong, var(--border-soft)); border-radius: var(--radius-control, 8px); color: var(--text-main); background: transparent; font-size: 12px; cursor: pointer; }
.navopath-class-timetable-opacity { display: flex; align-items: center; gap: 10px; padding-top: 10px; border-top: 1px solid var(--paper-rule, var(--border-soft)); color: var(--text-main); font-size: 13px; font-weight: 600; }
.navopath-class-timetable-opacity input[type="range"] { flex: 1; min-width: 72px; accent-color: var(--accent-active); }
.navopath-class-timetable-opacity output { color: var(--text-muted); font: 600 12px/1.2 var(--paper-mono, monospace); }
`;

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const plugin: PluginModuleV2 = {
  onload(ctx: PluginContextV2) {
    const zh = ctx.language === "zh";
    const name = zh ? "课表" : "Class timetable";
    ctx.calendar.registerBackground(event => event.fixedCourse === true && !event.timetableHidden);
    ctx.ui.registerWorkspacePage({
      id: "class-timetable",
      name,
      async mount(container: HTMLElement) {
        const doc = container.ownerDocument;
        let mounted = true;
        const isCurrent = () => mounted && !ctx.signal.aborted;

        const style = doc.createElement("style");
        style.textContent = TIMETABLE_CSS;

        const root = doc.createElement("section");
        root.className = "navopath-class-timetable";

        const head = doc.createElement("header");
        head.className = "navopath-class-timetable-head";
        const headCopy = doc.createElement("div");
        const heading = doc.createElement("h2");
        heading.textContent = name;
        headCopy.append(heading);
        const countBadge = doc.createElement("span");
        countBadge.className = "navopath-class-timetable-count";
        head.append(headCopy, countBadge);

        const controls = doc.createElement("div");
        controls.className = "navopath-class-timetable-controls";
        const actions = doc.createElement("div");
        actions.className = "navopath-class-timetable-actions";

        const fileLabel = doc.createElement("label");
        fileLabel.className = "navopath-class-timetable-file";
        const fileText = doc.createElement("span");
        fileText.textContent = zh ? "导入课表 JSON" : "Import timetable JSON";
        const input = doc.createElement("input");
        input.type = "file";
        input.multiple = true;
        input.accept = ".json,application/json";
        input.setAttribute("aria-label", zh ? "选择课表 JSON" : "Select timetable JSON");
        fileLabel.append(fileText, input);

        const toggleLabel = doc.createElement("label");
        toggleLabel.className = "navopath-class-timetable-toggle";
        const weekly = doc.createElement("input");
        weekly.type = "checkbox";
        weekly.checked = true;
        toggleLabel.append(weekly, doc.createTextNode(zh ? "每周重复" : "Repeat weekly"));
        actions.append(fileLabel, toggleLabel);

        const hint = doc.createElement("p");
        hint.className = "navopath-class-timetable-hint";
        hint.textContent = zh
          ? "JSON 数组字段：title, date (YYYY-MM-DD), startTime, endTime (HH:MM), 可选 location"
          : "JSON array fields: title, date (YYYY-MM-DD), startTime, endTime (HH:MM), optional location";

        const status = doc.createElement("p");
        status.className = "navopath-class-timetable-status";
        status.setAttribute("role", "status");

        const opacityControl = doc.createElement("label");
        opacityControl.className = "navopath-class-timetable-opacity";
        const opacityLabel = doc.createElement("span");
        opacityLabel.textContent = zh ? "重叠任务透明度" : "Overlap opacity";
        const opacityInput = doc.createElement("input");
        opacityInput.type = "range";
        opacityInput.min = "80";
        opacityInput.max = "100";
        opacityInput.step = "5";
        opacityInput.setAttribute("aria-label", zh ? "重叠任务透明度" : "Overlap opacity");
        const opacityValue = doc.createElement("output");
        const savedOpacity = Number(await ctx.settings.read("overlapTaskOpacity").catch(() => 100));
        opacityInput.value = String(Number.isFinite(savedOpacity) ? Math.round(Math.max(80, Math.min(100, savedOpacity)) / 5) * 5 : 100);
        opacityValue.textContent = `${opacityInput.value}%`;
        opacityInput.oninput = () => { opacityValue.textContent = `${opacityInput.value}%`; };
        opacityInput.onchange = () => {
          const value = Number(opacityInput.value);
          void ctx.settings.write("overlapTaskOpacity", Number.isFinite(value) ? Math.round(Math.max(80, Math.min(100, value)) / 5) * 5 : 100)
            .catch((error: unknown) => { if (isCurrent()) status.textContent = error instanceof Error ? error.message : String(error); });
        };
        opacityControl.append(opacityLabel, opacityInput, opacityValue);
        controls.append(actions, opacityControl, hint, status);

        const empty = doc.createElement("p");
        empty.className = "df-empty-state";
        empty.dataset.compact = "true";
        empty.textContent = zh
          ? "还没有课程。选择一个 JSON 课表文件开始。"
          : "No classes yet. Choose a timetable JSON file to get started.";

        const groupsContainer = doc.createElement("div");
        groupsContainer.className = "navopath-class-timetable-groups";
        const expanded = new Set<string>();
        let queue = Promise.resolve();
        const report = (message: string) => { if (isCurrent()) status.textContent = message; };
        const enqueue = (action: () => Promise<void>) => {
          queue = queue.then(async () => { if (isCurrent()) await action(); })
            .catch((error: unknown) => report(error instanceof Error ? error.message : String(error)));
          return queue;
        };
        const button = (copy: string, className: string) => {
          const element = doc.createElement("button");
          element.type = "button";
          element.textContent = copy;
          element.className = className;
          return element;
        };

        const renderCourses = async () => {
          if (!isCurrent()) return;
          const courses = await ctx.calendar.courses.list();
          if (!isCurrent()) return;
          const groups = groupTimetables(courses);
          countBadge.textContent = zh ? `${groups.length} 套课表` : `${groups.length} timetable${groups.length === 1 ? "" : "s"}`;
          empty.hidden = groups.length > 0;
          const overlaps = findOverlappingCourses(courses);
          if (overlaps.length > 0 && !status.textContent) {
            const [first, second] = overlaps[0];
            status.textContent = zh
              ? `发现 ${overlaps.length} 处课程时间重叠：「${first.title}」(${first.startTime}–${first.endTime}) 与「${second.title}」(${second.startTime}–${second.endTime})`
              : `${overlaps.length} course overlap(s): “${first.title}” (${first.startTime}–${first.endTime}) and “${second.title}” (${second.startTime}–${second.endTime})`;
          }
          groupsContainer.replaceChildren();
          for (const group of groups) {
            const title = group.name || (zh ? "原有课表" : "Original timetable");
            const details = doc.createElement("details");
            details.className = "navopath-class-timetable-group";
            details.open = expanded.has(group.id);
            details.ontoggle = () => { if (details.open) expanded.add(group.id); else expanded.delete(group.id); };
            const summary = doc.createElement("summary");
            const swatch = doc.createElement("span");
            swatch.className = "navopath-class-timetable-swatch";
            swatch.style.backgroundColor = group.color || "#8a8173";
            const groupName = doc.createElement("span");
            groupName.textContent = title;
            const groupCount = doc.createElement("span");
            groupCount.className = "navopath-class-timetable-count";
            groupCount.textContent = String(group.events.length);
            summary.append(swatch, groupName, groupCount);
            if (group.hidden) {
              const marker = doc.createElement("span");
              marker.textContent = zh ? "已隐藏" : "Hidden";
              summary.append(marker);
            }
            const options = doc.createElement("div");
            options.className = "navopath-class-timetable-group-options";
            const rename = doc.createElement("input");
            rename.type = "text";
            rename.value = title;
            rename.maxLength = 80;
            rename.setAttribute("aria-label", zh ? "课表名称" : "Timetable name");
            rename.onkeydown = event => { if (event.key === "Enter") rename.blur(); };
            rename.onchange = () => {
              const next = rename.value.trim();
              if (!next) { rename.value = title; return; }
              void enqueue(async () => { await ctx.calendar.courses.updateGroup(group.id, { name: next }); });
            };
            const color = doc.createElement("input");
            color.type = "color";
            color.value = group.color || "#8a8173";
            color.setAttribute("aria-label", zh ? "课表颜色" : "Timetable color");
            color.onchange = () => {
              const next = color.value;
              void enqueue(async () => { await ctx.calendar.courses.updateGroup(group.id, { color: next }); });
            };
            const visibility = doc.createElement("label");
            visibility.className = "navopath-class-timetable-toggle";
            const visible = doc.createElement("input");
            visible.type = "checkbox";
            visible.checked = !group.hidden;
            visible.onchange = () => {
              const hidden = !visible.checked;
              void enqueue(async () => { await ctx.calendar.courses.updateGroup(group.id, { hidden }); });
            };
            visibility.append(visible, doc.createTextNode(zh ? "显示" : "Show"));
            const remove = button(zh ? "删除课表" : "Remove timetable", "navopath-class-timetable-clear");
            const confirm = button(zh ? "确认删除本套" : "Confirm removal", "navopath-class-timetable-remove");
            const cancel = button(zh ? "取消" : "Cancel", "navopath-class-timetable-remove");
            confirm.hidden = cancel.hidden = true;
            remove.onclick = () => { remove.hidden = true; confirm.hidden = cancel.hidden = false; confirm.focus(); };
            cancel.onclick = () => { confirm.hidden = cancel.hidden = true; remove.hidden = false; remove.focus(); };
            confirm.onclick = () => { void enqueue(async () => { await ctx.calendar.courses.removeGroup(group.id); }); };
            options.append(rename, color, visibility, remove, confirm, cancel);

            const list = doc.createElement("ul");
            list.className = "navopath-class-timetable-list";
            const sorted = [...group.events].sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
            for (const course of sorted) {
              const item = doc.createElement("li");
              item.className = "navopath-class-timetable-item";
              const info = doc.createElement("div");
              info.className = "navopath-class-timetable-item-main";
              const courseName = doc.createElement("span");
              courseName.className = "navopath-class-timetable-item-title";
              courseName.textContent = course.title;
              const meta = doc.createElement("span");
              meta.className = "navopath-class-timetable-item-meta";
              meta.textContent = [
                `${course.date} ${course.startTime}–${course.endTime}`,
                course.recurrence?.frequency === "weekly" ? (zh ? "每周" : "Weekly") : (zh ? "单次" : "Once"),
                ...(course.details ? [course.details] : []),
              ].join(" · ");
              info.append(courseName, meta);
              const removeCourse = button(zh ? "删除" : "Remove", "navopath-class-timetable-remove");
              removeCourse.setAttribute("aria-label", zh ? `删除 ${course.title}` : `Remove ${course.title}`);
              removeCourse.onclick = () => { void enqueue(async () => { await ctx.calendar.courses.removeCourse(course.id); }); };
              item.append(info, removeCourse);
              list.append(item);
            }
            details.append(summary, options, list);
            groupsContainer.append(details);
          }
        };

        const offData = ctx.calendar.courses.subscribe(() => { void renderCourses(); });

        input.onchange = () => {
          const files = Array.from(input.files ?? []);
          const repeat = weekly.checked;
          input.value = "";
          if (!files.length) return;
          void enqueue(async () => {
            let imported = 0;
            const failures: string[] = [];
            for (const file of files) {
              if (!isCurrent()) return;
              try {
                if (file.size > 2 * 1024 * 1024) throw Error(zh ? "文件需小于 2 MB" : "File must be below 2 MB");
                const events = parseTimetableJson(await file.text());
                if (!isCurrent()) return;
                if (!events.length) throw Error(zh ? "没有可导入的课程" : "No classes to import");
                const mapped = repeat
                  ? events.map(e => ({
                    ...e,
                    recurrence: {
                      mode: "scheduled" as const,
                      frequency: "weekly" as const,
                      startDate: e.date,
                      startTime: e.startTime,
                      durationMinutes: toMinutes(e.endTime) - toMinutes(e.startTime),
                    },
                  }))
                  : events;
                const existingGroups = groupTimetables(await ctx.calendar.courses.list());
                const colors = new Set(existingGroups.map(group => group.color.toLowerCase()));
                const color = TIMETABLE_COLORS.find(option => !colors.has(option.toLowerCase()))
                  ?? TIMETABLE_COLORS[existingGroups.length % TIMETABLE_COLORS.length];
                await ctx.calendar.courses.merge(mapped, {
                  id: crypto.randomUUID(),
                  name: file.name.replace(/\.json$/i, "").trim().slice(0, 80) || (zh ? "课表" : "Timetable"),
                  color,
                });
                imported++;
              } catch (error) {
                failures.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
              }
            }
            const overlapCount = findOverlappingCourses(await ctx.calendar.courses.list()).length;
            const overlapNote = overlapCount ? (zh ? `注意：存在 ${overlapCount} 处课程时间重叠` : `Note: ${overlapCount} overlapping course pair(s) detected`) : "";
            report([imported && (zh ? `已导入 ${imported} 套课表。` : `Imported ${imported} timetable(s).`), overlapNote, ...failures].filter(Boolean).join(" · "));
          });
        };

        root.append(head, controls, empty, groupsContainer);
        container.append(style, root);
        await renderCourses();

        return () => {
          mounted = false;
          void offData();
          input.onchange = null;
          opacityInput.oninput = null;
          opacityInput.onchange = null;
          container.replaceChildren();
        };
      },
    });
  },
};

export default plugin;
