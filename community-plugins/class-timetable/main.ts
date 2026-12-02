import { parseTimetableJson, mergeTimetable } from './parser';

export default {
  onload(ctx: any) {
    const zh = ctx.language === 'zh';
    const name = zh ? '课表' : 'Class timetable';
    ctx.calendar.registerBackground((event: any) => event.fixedCourse === true);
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
      const description = document.createElement('p');
      description.className = 'navopath-class-timetable-subtitle';
      description.textContent = zh
        ? '导入 JSON 课表为时间轴背景。课程使用暖纸色实底；仅实际重叠的任务可调透明度，默认 100%。停用插件不会删除数据。'
        : 'Import JSON classes as timeline backgrounds. Classes use a warm-paper solid fill; opacity affects only overlapping tasks and defaults to 100%. Disabling keeps data.';
      headCopy.append(heading, description);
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
      input.accept = '.json,application/json';
      input.setAttribute('aria-label', zh ? '选择课表 JSON' : 'Select timetable JSON');
      fileLabel.append(fileText, input);

      const label = document.createElement('label');
      label.className = 'navopath-class-timetable-toggle';
      const weekly = document.createElement('input');
      weekly.type = 'checkbox';
      weekly.checked = true;
      label.append(weekly, document.createTextNode(zh ? '每周重复' : 'Repeat weekly'));

      const clearButton = document.createElement('button');
      clearButton.type = 'button';
      clearButton.className = 'navopath-class-timetable-clear';
      clearButton.textContent = zh ? '清空课表' : 'Clear classes';

      actions.append(fileLabel, label, clearButton);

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

      const list = document.createElement('ul');
      list.className = 'navopath-class-timetable-list';

      const removeCourse = async (courseId: string) => {
        const current = ctx.app.getData();
        const nextEvents = current.events.filter((event: any) => event.id !== courseId);
        if (nextEvents.length === current.events.length) return;
        await ctx.app.saveData({ ...current, events: nextEvents });
        if (mounted) status.textContent = zh ? '已移除该课程。' : 'Class removed.';
      };

      const renderCourses = () => {
        const courses = (ctx.app.getData().events || [])
          .filter((event: any) => event.fixedCourse)
          .slice()
          .sort((a: any, b: any) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
        countBadge.textContent = zh ? `${courses.length} 节课程` : `${courses.length} class${courses.length === 1 ? '' : 'es'}`;
        clearButton.hidden = courses.length === 0;
        list.replaceChildren();
        if (courses.length === 0) {
          if (!empty.isConnected) root.append(empty);
          list.remove();
          return;
        }
        empty.remove();
        for (const course of courses) {
          const item = document.createElement('li');
          item.className = 'navopath-class-timetable-item';
          const info = document.createElement('div');
          info.className = 'navopath-class-timetable-item-main';
          const title = document.createElement('span');
          title.className = 'navopath-class-timetable-item-title';
          title.textContent = course.title;
          const meta = document.createElement('span');
          meta.className = 'navopath-class-timetable-item-meta';
          const parts = [
            `${course.date} ${course.startTime}–${course.endTime}`,
            course.recurrence?.frequency === 'weekly' ? (zh ? '每周' : 'Weekly') : (zh ? '单次' : 'Once'),
            ...(course.details ? [course.details] : []),
          ];
          meta.textContent = parts.join(' · ');
          info.append(title, meta);

          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'navopath-class-timetable-remove';
          removeBtn.textContent = zh ? '删除' : 'Remove';
          removeBtn.setAttribute('aria-label', zh ? `删除 ${course.title}` : `Remove ${course.title}`);
          removeBtn.onclick = () => {
            void removeCourse(course.id).catch((error) => {
              if (mounted) status.textContent = error instanceof Error ? error.message : String(error);
            });
          };
          item.append(info, removeBtn);
          list.append(item);
        }
        if (!list.isConnected) root.append(list);
      };

      const offData = ctx.events.on('data:changed', renderCourses);

      clearButton.onclick = async () => {
        const current = ctx.app.getData();
        const remaining = current.events.filter((event: any) => !event.fixedCourse);
        if (remaining.length === current.events.length) return;
        try {
          await ctx.app.saveData({ ...current, events: remaining });
          if (mounted) status.textContent = zh ? '已清空所有课程。' : 'All classes cleared.';
        } catch (error) {
          if (mounted) status.textContent = error instanceof Error ? error.message : String(error);
        }
      };

      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          if (file.size > 2 * 1024 * 1024) throw Error(zh ? '文件需小于 2 MB' : 'File must be below 2 MB');
          const events = parseTimetableJson(await file.text());
          if (!mounted || ctx.app.getAccountId() !== account) return;
          if (weekly.checked) {
            for (const e of events) {
              const mins = (t: string) => +t.slice(0, 2) * 60 + (+t.slice(3));
              e.recurrence = {
                mode: 'scheduled',
                frequency: 'weekly',
                startDate: e.date,
                startTime: e.startTime,
                durationMinutes: mins(e.endTime!) - mins(e.startTime!),
              };
            }
          }
          const current = ctx.app.getData();
          const next = mergeTimetable(current, events);
          if (next !== current) await ctx.app.saveData(next);
          if (mounted) {
            status.textContent = zh
              ? `已添加 ${next.events.length - current.events.length} 节课程；重复项自动跳过。`
              : `Added ${next.events.length - current.events.length} classes; duplicates skipped.`;
          }
        } catch (error) {
          if (mounted) status.textContent = error instanceof Error ? error.message : String(error);
        } finally {
          input.value = '';
        }
      };

      root.append(head, controls);
      container.append(root);
      renderCourses();

      return () => {
        mounted = false;
        offData();
        input.onchange = null;
        opacityInput.oninput = null;
        opacityInput.onchange = null;
        clearButton.onclick = null;
        container.replaceChildren();
      };
    });
  },
};
