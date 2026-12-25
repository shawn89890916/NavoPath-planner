import { parseTimetableJson, mergeTimetable, listTimetables, updateTimetable, removeTimetable, findOverlappingCourses, TIMETABLE_COLORS } from './parser';

export default {
  onload(ctx: any) {
    const zh = ctx.language === 'zh';
    const name = zh ? '课表' : 'Class timetable';
    ctx.calendar.registerBackground((event: any) => event.fixedCourse === true && !event.timetableHidden);
    ctx.ui.registerPage(name, (container: HTMLElement) => {
      let mounted = true;
      const account = ctx.app.getAccountId();

      const root = document.createElement('section');
      root.className = 'navopath-class-timetable';

      const head = document.createElement('header');
      head.className = 'navopath-class-timetable-head';
      const headCopy = document.createElement('div');
      const heading = document.createElement('h2');
      heading.textContent = name;
      headCopy.append(heading);
      const countBadge = document.createElement('span');
      countBadge.className = 'navopath-class-timetable-count';
      head.append(headCopy, countBadge);

      const controls = document.createElement('div');
      controls.className = 'navopath-class-timetable-controls';
      const actions = document.createElement('div');
      actions.className = 'navopath-class-timetable-actions';

      const fileLabel = document.createElement('label');
      fileLabel.className = 'navopath-class-timetable-file';
      const fileText = document.createElement('span');
      fileText.textContent = zh ? '导入课表 JSON' : 'Import timetable JSON';
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = '.json,application/json';
      input.setAttribute('aria-label', zh ? '选择课表 JSON' : 'Select timetable JSON');
      fileLabel.append(fileText, input);

      const label = document.createElement('label');
      label.className = 'navopath-class-timetable-toggle';
      const weekly = document.createElement('input');
      weekly.type = 'checkbox';
      weekly.checked = true;
      label.append(weekly, document.createTextNode(zh ? '每周重复' : 'Repeat weekly'));

      actions.append(fileLabel, label);

      const hint = document.createElement('p');
      hint.className = 'navopath-class-timetable-hint';
      hint.textContent = zh
        ? 'JSON 数组字段：title, date (YYYY-MM-DD), startTime, endTime (HH:MM), 可选 location'
        : 'JSON array fields: title, date (YYYY-MM-DD), startTime, endTime (HH:MM), optional location';

      const status = document.createElement('p');
      status.className = 'navopath-class-timetable-status';
      status.setAttribute('role', 'status');

      // The host overlap flag keeps this preference scoped to real task/course intersections.
      const opacityControl = document.createElement('label');
      opacityControl.className = 'navopath-class-timetable-opacity';
      const opacityLabel = document.createElement('span');
      opacityLabel.textContent = zh ? '重叠任务透明度' : 'Overlap opacity';
      const opacityInput = document.createElement('input');
      opacityInput.type = 'range';
      opacityInput.min = '80';
      opacityInput.max = '100';
      opacityInput.step = '5';
      opacityInput.setAttribute('aria-label', zh ? '重叠任务透明度' : 'Overlap opacity');
      const currentOpacity = Number(ctx.settings.get().overlapTaskOpacity);
      opacityInput.value = String(Number.isFinite(currentOpacity) ? Math.round(Math.max(80, Math.min(100, currentOpacity)) / 5) * 5 : 100);
      const opacityValue = document.createElement('output');
      opacityValue.textContent = `${opacityInput.value}%`;
      opacityInput.oninput = () => { opacityValue.textContent = `${opacityInput.value}%`; };
      opacityInput.onchange = () => {
        const value = Number(opacityInput.value);
        void ctx.settings.save({ overlapTaskOpacity: Number.isFinite(value) ? Math.round(Math.max(80, Math.min(100, value)) / 5) * 5 : 100 })
          .catch((error: unknown) => { if (mounted) status.textContent = error instanceof Error ? error.message : String(error); });
      };
      opacityControl.append(opacityLabel, opacityInput, opacityValue);

      controls.append(actions, opacityControl, hint, status);

      const empty = document.createElement('p');
      empty.className = 'df-empty-state';
      empty.dataset.compact = 'true';
      empty.textContent = zh
        ? '还没有课程。选择一个 JSON 课表文件开始。'
        : 'No classes yet. Choose a timetable JSON file to get started.';

      const groupsContainer = document.createElement('div');
      groupsContainer.className = 'navopath-class-timetable-groups';
      const expanded = new Set<string>();
      let queue = Promise.resolve();
      const isCurrent = () => mounted && ctx.app.getAccountId() === account;
      const report = (message: string) => { if (isCurrent()) status.textContent = message; };
      const enqueue = (action: () => Promise<void>) => {
        queue = queue.then(async () => {
          if (isCurrent()) await action();
        }).catch((error: unknown) => report(error instanceof Error ? error.message : String(error)));
        return queue;
      };
      const button = (copy: string, className: string) => {
        const element = document.createElement('button');
        element.type = 'button';
        element.textContent = copy;
        element.className = className;
        return element;
      };
      const save = async (transform: (data: any) => any) => {
        if (!isCurrent()) return;
        const current = ctx.app.getData();
        const next = transform(current);
        if (next !== current) await ctx.app.saveData(next);
      };

      const renderCourses = () => {
        if (!isCurrent()) return;
        const groups = listTimetables(ctx.app.getData());
        countBadge.textContent = zh ? `${groups.length} 套课表` : `${groups.length} timetable${groups.length === 1 ? '' : 's'}`;
        empty.hidden = groups.length > 0;
        const overlaps = findOverlappingCourses(ctx.app.getData().events || []);
        if (overlaps.length > 0 && !status.textContent) {
          const [first, second] = overlaps[0];
          status.textContent = zh
            ? `发现 ${overlaps.length} 处课程时间重叠：「${first.title}」(${first.startTime}–${first.endTime}) 与「${second.title}」(${second.startTime}–${second.endTime})`
            : `${overlaps.length} course overlap(s): “${first.title}” (${first.startTime}–${first.endTime}) and “${second.title}” (${second.startTime}–${second.endTime})`;
        }
        groupsContainer.replaceChildren();
        for (const group of groups) {
          const title = group.name || (zh ? '原有课表' : 'Original timetable');
          const details = document.createElement('details');
          details.className = 'navopath-class-timetable-group';
          details.open = expanded.has(group.id);
          details.ontoggle = () => { if (details.open) expanded.add(group.id); else expanded.delete(group.id); };
          const summary = document.createElement('summary');
          const swatch = document.createElement('span');
          swatch.className = 'navopath-class-timetable-swatch';
          swatch.style.backgroundColor = group.color || '#8a8173';
          const groupName = document.createElement('span');
          groupName.textContent = title;
          const groupCount = document.createElement('span');
          groupCount.className = 'navopath-class-timetable-count';
          groupCount.textContent = String(group.events.length);
          summary.append(swatch, groupName, groupCount);
          if (group.hidden) {
            const marker = document.createElement('span');
            marker.textContent = zh ? '已隐藏' : 'Hidden';
            summary.append(marker);
          }
          const options = document.createElement('div');
          options.className = 'navopath-class-timetable-group-options';
          const rename = document.createElement('input');
          rename.type = 'text';
          rename.value = title;
          rename.maxLength = 80;
          rename.setAttribute('aria-label', zh ? '课表名称' : 'Timetable name');
          rename.onkeydown = event => { if (event.key === 'Enter') rename.blur(); };
          rename.onchange = () => {
            const next = rename.value.trim();
            if (!next) { rename.value = title; return; }
            void enqueue(() => save(data => updateTimetable(data, group.id, { name: next })));
          };
          const color = document.createElement('input');
          color.type = 'color';
          color.value = group.color || '#8a8173';
          color.setAttribute('aria-label', zh ? '课表颜色' : 'Timetable color');
          color.onchange = () => {
            const next = color.value;
            void enqueue(() => save(data => updateTimetable(data, group.id, { color: next })));
          };
          const visibility = document.createElement('label');
          visibility.className = 'navopath-class-timetable-toggle';
          const visible = document.createElement('input');
          visible.type = 'checkbox';
          visible.checked = !group.hidden;
          visible.onchange = () => {
            const hidden = !visible.checked;
            void enqueue(() => save(data => updateTimetable(data, group.id, { hidden })));
          };
          visibility.append(visible, document.createTextNode(zh ? '显示' : 'Show'));
          const remove = button(zh ? '删除课表' : 'Remove timetable', 'navopath-class-timetable-clear');
          const confirm = button(zh ? '确认删除本套' : 'Confirm removal', 'navopath-class-timetable-remove');
          const cancel = button(zh ? '取消' : 'Cancel', 'navopath-class-timetable-remove');
          confirm.hidden = cancel.hidden = true;
          remove.onclick = () => { remove.hidden = true; confirm.hidden = cancel.hidden = false; confirm.focus(); };
          cancel.onclick = () => { confirm.hidden = cancel.hidden = true; remove.hidden = false; remove.focus(); };
          confirm.onclick = () => { void enqueue(() => save(data => removeTimetable(data, group.id))); };
          options.append(rename, color, visibility, remove, confirm, cancel);
          const list = document.createElement('ul');
          list.className = 'navopath-class-timetable-list';
          const courses = [...group.events].sort((a, b) =>
            `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
          for (const course of courses) {
            const item = document.createElement('li');
            item.className = 'navopath-class-timetable-item';
            const info = document.createElement('div');
            info.className = 'navopath-class-timetable-item-main';
            const name = document.createElement('span');
            name.className = 'navopath-class-timetable-item-title';
            name.textContent = course.title;
            const meta = document.createElement('span');
            meta.className = 'navopath-class-timetable-item-meta';
            meta.textContent = [
              `${course.date} ${course.startTime}–${course.endTime}`,
              course.recurrence?.frequency === 'weekly' ? (zh ? '每周' : 'Weekly') : (zh ? '单次' : 'Once'),
              ...(course.details ? [course.details] : []),
            ].join(' · ');
            info.append(name, meta);
            const removeCourse = button(zh ? '删除' : 'Remove', 'navopath-class-timetable-remove');
            removeCourse.setAttribute('aria-label', zh ? `删除 ${course.title}` : `Remove ${course.title}`);
            removeCourse.onclick = () => {
              void enqueue(() => save(data => ({
                ...data, events: data.events.filter((event: any) => event.id !== course.id),
              })));
            };
            item.append(info, removeCourse);
            list.append(item);
          }
          details.append(summary, options, list);
          groupsContainer.append(details);
        }
      };

      const offData = ctx.events.on('data:changed', renderCourses);

      input.onchange = () => {
        const files = Array.from(input.files ?? []);
        const repeat = weekly.checked;
        input.value = '';
        if (!files.length) return;
        void enqueue(async () => {
          let imported = 0;
          const failures: string[] = [];
          for (const file of files) {
            if (!isCurrent()) return;
            try {
              if (file.size > 2 * 1024 * 1024) throw Error(zh ? '文件需小于 2 MB' : 'File must be below 2 MB');
              const events = parseTimetableJson(await file.text());
              if (!isCurrent()) return;
              if (!events.length) throw Error(zh ? '没有可导入的课程' : 'No classes to import');
              if (repeat) {
                const mins = (t: string) => +t.slice(0, 2) * 60 + (+t.slice(3));
                for (const e of events) {
                  e.recurrence = {
                    mode: 'scheduled',
                    frequency: 'weekly',
                    startDate: e.date,
                    startTime: e.startTime,
                    durationMinutes: mins(e.endTime!) - mins(e.startTime!),
                  };
                }
              }
              await save(data => {
                const groups = listTimetables(data);
                const colors = new Set(groups.map(group => group.color.toLowerCase()));
                const color = TIMETABLE_COLORS.find(option => !colors.has(option.toLowerCase()))
                  ?? TIMETABLE_COLORS[groups.length % TIMETABLE_COLORS.length];
                return mergeTimetable(data, events, {
                  id: crypto.randomUUID(),
                  name: file.name.replace(/\.json$/i, '').trim().slice(0, 80) || (zh ? '课表' : 'Timetable'),
                  color,
                });
              });
              imported++;
            } catch (error) {
              failures.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
            }
          }
          const overlapCount = findOverlappingCourses(ctx.app.getData().events || []).length;
          const overlapNote = overlapCount ? (zh ? `注意：存在 ${overlapCount} 处课程时间重叠` : `Note: ${overlapCount} overlapping course pair(s) detected`) : '';
          report([imported && (zh ? `已导入 ${imported} 套课表。` : `Imported ${imported} timetable(s).`), overlapNote, ...failures].filter(Boolean).join(' · '));
        });
      };

      root.append(head, controls, empty, groupsContainer);
      container.append(root);
      renderCourses();

      return () => {
        mounted = false;
        offData();
        input.onchange = null;
        opacityInput.oninput = null;
        opacityInput.onchange = null;
        container.replaceChildren();
      };
    });
  },
};
