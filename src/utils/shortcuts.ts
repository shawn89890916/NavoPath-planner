export type ShortcutScope = "global" | "timeline" | "mode" | "timer";

export type ShortcutDefinition = {
  id: string;
  labelZh: string;
  labelEn: string;
  keys: string[];
  scope: ShortcutScope;
};

export type ShortcutGroup = {
  scope: ShortcutScope;
  shortcuts: ShortcutDefinition[];
};

export const SHORTCUTS: ShortcutDefinition[] = [
  { id: "command-search", labelZh: "搜索", labelEn: "Search", keys: ["Ctrl/Cmd+K"], scope: "global" },
  { id: "help", labelZh: "快捷键帮助", labelEn: "Shortcut help", keys: ["?"], scope: "global" },
  { id: "undo-task-operation", labelZh: "撤回上一步任务操作", labelEn: "Undo last task action", keys: ["Ctrl/Cmd+Z"], scope: "global" },
  { id: "redo-intent", labelZh: "重做计划日期修改", labelEn: "Redo planned date change", keys: ["Ctrl/Cmd+Shift+Z"], scope: "global" },
  { id: "new-task", labelZh: "新任务", labelEn: "New task", keys: ["N"], scope: "global" },
  { id: "previous-date", labelZh: "上一时间范围（按当前视图步长）", labelEn: "Previous range (by view)", keys: ["J"], scope: "timeline" },
  { id: "next-date", labelZh: "下一时间范围（按当前视图步长）", labelEn: "Next range (by view)", keys: ["K"], scope: "timeline" },
  { id: "today", labelZh: "回到现在（切至日视图）", labelEn: "Back to now (Day view)", keys: ["T"], scope: "timeline" },
  { id: "day-view", labelZh: "日视图", labelEn: "Day view", keys: ["D", "1"], scope: "timeline" },
  { id: "three-day-view", labelZh: "三日视图", labelEn: "3-day view", keys: ["2"], scope: "timeline" },
  { id: "week-view", labelZh: "周视图", labelEn: "Week view", keys: ["W", "3"], scope: "timeline" },
  { id: "month-view", labelZh: "月视图", labelEn: "Month view", keys: ["M", "4"], scope: "timeline" },
  { id: "execute", labelZh: "返回执行时间轴", labelEn: "Return to Execute timeline", keys: ["E"], scope: "mode" },
  { id: "timer-toggle", labelZh: "开始/暂停计时", labelEn: "Start/pause timer", keys: ["Space"], scope: "timer" },
];

export function isTypingContext(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  if (typeof HTMLElement !== "undefined" && target instanceof HTMLElement) {
    const tag = target.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable || Boolean(target.closest('[role="textbox"], [role="searchbox"]'));
  }
  const candidate = target as { tagName?: string; isContentEditable?: boolean };
  const tag = String(candidate.tagName || "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || Boolean(candidate.isContentEditable);
}

export function isInteractiveControl(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  if (typeof HTMLElement !== "undefined" && target instanceof HTMLElement) {
    return Boolean(target.closest('button, a[href], summary, [role="button"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="tab"], [role="radio"], [role="option"], [role="slider"]'));
  }
  const candidate = target as { tagName?: string; role?: string };
  const tag = String(candidate.tagName || "").toLowerCase();
  const role = String(candidate.role || "").toLowerCase();
  return tag === "button" || tag === "a" || tag === "summary" || ["button", "checkbox", "switch", "menuitem", "tab", "radio", "option", "slider"].includes(role);
}

export function groupShortcutsByScope(shortcuts: ShortcutDefinition[] = SHORTCUTS): ShortcutGroup[] {
  const groups: ShortcutGroup[] = [];
  for (const shortcut of shortcuts) {
    let group = groups.find((item) => item.scope === shortcut.scope);
    if (!group) {
      group = { scope: shortcut.scope, shortcuts: [] };
      groups.push(group);
    }
    group.shortcuts.push(shortcut);
  }
  return groups;
}

export function matchShortcut(event: KeyboardEvent, shortcuts: ShortcutDefinition[] = SHORTCUTS): ShortcutDefinition | null {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return null;
  const searchInText = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toUpperCase() === "K";
  if (isTypingContext(event.target) && !searchInText) return null;
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  const hasPrimary = event.ctrlKey || event.metaKey;
  return shortcuts.find((shortcut) => shortcut.keys.some((combo) => {
    if (combo === "Ctrl/Cmd+Shift+Z") return hasPrimary && event.shiftKey && !event.altKey && !event.repeat && key === "Z";
    if (combo === "Ctrl/Cmd+Z") return hasPrimary && !event.shiftKey && !event.altKey && !event.repeat && key === "Z";
    if (combo === "Ctrl/Cmd+K") return hasPrimary && !event.altKey && !event.shiftKey && !event.repeat && key === "K";
    if (combo.toUpperCase() === "SPACE") {
      return !event.ctrlKey && !event.metaKey && !event.altKey && !isInteractiveControl(event.target) && (event.key === " " || key.toUpperCase() === "SPACE");
    }
    return !event.ctrlKey && !event.metaKey && !event.altKey && combo.toUpperCase() === key.toUpperCase();
  })) || null;
}
