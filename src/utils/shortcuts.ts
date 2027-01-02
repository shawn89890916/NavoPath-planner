import type { Language } from "../types";
import { formatShortcutKeys, formatShortcutSteps, isApplePlatform } from "./shortcutFormat";

export { formatShortcutKeys, formatShortcutSteps, isApplePlatform };

export type ShortcutScope = "global" | "chord" | "navigation" | "task" | "placement" | "drawer" | "timeline" | "timer";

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

export const CHORD_LEADERS = ["G"] as const;

export const SHORTCUTS: ShortcutDefinition[] = [
  // Global (12)
  { id: "command-search", labelZh: "搜索与命令面板", labelEn: "Command menu & search", keys: ["Ctrl/Cmd+K", "/"], scope: "global" },
  { id: "help", labelZh: "快捷键速查", labelEn: "Keyboard shortcuts", keys: ["?"], scope: "global" },
  { id: "alt-select", labelZh: "按住 Alt 快速选中", labelEn: "Hold Alt to quick-select", keys: ["Alt+1–9"], scope: "global" },
  { id: "new-task", labelZh: "新建任务弹窗", labelEn: "New task dialog", keys: ["N", "C"], scope: "global" },
  { id: "quick-add", labelZh: "聚焦底部快速添加", labelEn: "Focus quick-add input", keys: ["Q"], scope: "global" },
  { id: "toggle-ai", labelZh: "打开/关闭 Navo AI", labelEn: "Toggle Navo AI", keys: ["I"], scope: "global" },
  { id: "toggle-sidebar", labelZh: "折叠/展开任务区", labelEn: "Toggle task sidebar", keys: ["\\"], scope: "global" },
  { id: "toggle-fullscreen", labelZh: "切换时间轴全屏", labelEn: "Toggle timeline fullscreen", keys: ["Z"], scope: "global" },
  { id: "auto-plan", labelZh: "AI 智能排程今天", labelEn: "Auto-plan today", keys: ["A"], scope: "global" },
  { id: "open-settings", labelZh: "打开设置", labelEn: "Open Settings", keys: ["Ctrl/Cmd+,"], scope: "global" },
  { id: "undo-task-operation", labelZh: "撤回上一步任务操作", labelEn: "Undo last task action", keys: ["Ctrl/Cmd+Z"], scope: "global" },
  { id: "redo-intent", labelZh: "重做计划日期修改", labelEn: "Redo planned date change", keys: ["Ctrl/Cmd+Shift+Z"], scope: "global" },

  // Linear-style G then ... navigation chords (12)
  { id: "chord-today", labelZh: "回到现在", labelEn: "Go to Today (now)", keys: ["G then T"], scope: "chord" },
  { id: "chord-tasks", labelZh: "聚焦候选任务区", labelEn: "Go to Tasks", keys: ["G then I"], scope: "chord" },
  { id: "chord-timeline", labelZh: "聚焦时间轴", labelEn: "Go to Timeline", keys: ["G then L"], scope: "chord" },
  { id: "chord-day", labelZh: "切换日视图", labelEn: "Go to Day view", keys: ["G then D"], scope: "chord" },
  { id: "chord-three-day", labelZh: "切换三日视图", labelEn: "Go to 3-day view", keys: ["G then 2"], scope: "chord" },
  { id: "chord-week", labelZh: "切换周视图", labelEn: "Go to Week view", keys: ["G then W"], scope: "chord" },
  { id: "chord-month", labelZh: "切换月视图", labelEn: "Go to Month view", keys: ["G then M"], scope: "chord" },
  { id: "chord-ai", labelZh: "打开 Navo AI", labelEn: "Go to Navo AI", keys: ["G then A"], scope: "chord" },
  { id: "chord-history", labelZh: "打开活动历史", labelEn: "Go to Activity history", keys: ["G then H"], scope: "chord" },
  { id: "chord-notifications", labelZh: "打开通知中心", labelEn: "Go to Notifications", keys: ["G then N"], scope: "chord" },
  { id: "chord-settings", labelZh: "打开设置", labelEn: "Go to Settings", keys: ["G then S"], scope: "chord" },
  { id: "chord-plugins", labelZh: "打开插件市场", labelEn: "Go to Plugins", keys: ["G then P"], scope: "chord" },

  // Navigation (5)
  { id: "nav-next", labelZh: "选中下一项任务或日程", labelEn: "Select next task or block", keys: ["↓"], scope: "navigation" },
  { id: "nav-prev", labelZh: "选中上一项任务或日程", labelEn: "Select previous task or block", keys: ["↑"], scope: "navigation" },
  { id: "nav-switch-pane", labelZh: "在任务区与时间轴间切换焦点", labelEn: "Switch focus between Tasks & Timeline", keys: ["←", "→"], scope: "navigation" },
  { id: "open-selected", labelZh: "打开选中项详情", labelEn: "Open selected task details", keys: ["Enter"], scope: "navigation" },
  { id: "open-context-menu", labelZh: "打开选中项操作菜单", labelEn: "Open actions menu for selected item", keys: ["."], scope: "navigation" },

  // Task actions on selected/focused item (11)
  { id: "task-complete", labelZh: "标记完成 / 取消完成", labelEn: "Toggle complete", keys: ["X"], scope: "task" },
  { id: "task-schedule", labelZh: "键盘拖放安排或移动时间块", labelEn: "Keyboard schedule or move on timeline", keys: ["S"], scope: "task" },
  { id: "task-quick-schedule", labelZh: "一键自动安排到下一空档", labelEn: "Quick-schedule into next free slot", keys: ["Shift+S"], scope: "task" },
  { id: "task-unschedule", labelZh: "取消安排（移回任务区）", labelEn: "Unschedule back to tasks", keys: ["U"], scope: "task" },
  { id: "task-priority", labelZh: "循环切换优先级", labelEn: "Cycle priority", keys: ["P"], scope: "task" },
  { id: "task-duration-dec", labelZh: "缩短时长 15 分钟", labelEn: "Decrease duration by 15m", keys: ["["], scope: "task" },
  { id: "task-duration-inc", labelZh: "增加时长 15 分钟", labelEn: "Increase duration by 15m", keys: ["]"], scope: "task" },
  { id: "task-intent-cycle", labelZh: "循环切换计划日期（今天/明天/以后）", labelEn: "Cycle planned date", keys: ["L"], scope: "task" },
  { id: "task-focus-timer", labelZh: "为选中任务开始/暂停专注计时", labelEn: "Start/pause timer for selected task", keys: ["F"], scope: "task" },
  { id: "task-duplicate", labelZh: "复制选中任务", labelEn: "Duplicate selected task", keys: ["Shift+D"], scope: "task" },
  { id: "task-delete", labelZh: "删除选中任务", labelEn: "Delete selected task", keys: ["Delete", "Backspace"], scope: "task" },

  // Keyboard Timeline Placement Mode (7)
  { id: "placement-time", labelZh: "移动时间块 ±15 分钟", labelEn: "Move block ±15m", keys: ["↑", "↓"], scope: "placement" },
  { id: "placement-hour", labelZh: "移动时间块 ±1 小时", labelEn: "Move block ±1h", keys: ["Shift+↑", "Shift+↓"], scope: "placement" },
  { id: "placement-day", labelZh: "移动时间块至前一天 / 后一天", labelEn: "Move block ±1 day", keys: ["←", "→"], scope: "placement" },
  { id: "placement-duration", labelZh: "调整待排程时长 ±15 分钟", labelEn: "Resize placement duration ±15m", keys: ["[", "]"], scope: "placement" },
  { id: "placement-today", labelZh: "跳至今天下一个空档", labelEn: "Jump to today's next free slot", keys: ["T"], scope: "placement" },
  { id: "placement-confirm", labelZh: "确认放置到时间轴", labelEn: "Confirm placement on timeline", keys: ["Enter"], scope: "placement" },
  { id: "placement-cancel", labelZh: "取消排程并返回", labelEn: "Cancel placement", keys: ["Esc"], scope: "placement" },

  // Details & Panels (13)
  { id: "drawer-save", labelZh: "保存并关闭详情/弹窗", labelEn: "Save & close detail/dialog", keys: ["Ctrl/Cmd+Enter"], scope: "drawer" },
  { id: "drawer-close", labelZh: "关闭当前弹层或面板", labelEn: "Close active popover or panel", keys: ["Esc"], scope: "drawer" },
  { id: "drawer-priority-direct", labelZh: "直接设置优先级（高/中/低/无）", labelEn: "Set priority directly (High/Med/Low/None)", keys: ["1", "2", "3", "0"], scope: "drawer" },
  { id: "drawer-project", labelZh: "选择所属项目", labelEn: "Assign project", keys: ["#", "L"], scope: "drawer" },
  { id: "drawer-due", labelZh: "设置截止日期", labelEn: "Set due date", keys: ["D"], scope: "drawer" },
  { id: "drawer-repeat", labelZh: "设置重复规则", labelEn: "Edit repeat rule", keys: ["R"], scope: "drawer" },
  { id: "drawer-subtask", labelZh: "添加子任务", labelEn: "Add subtask", keys: ["A"], scope: "drawer" },
  { id: "drawer-ai-subtask", labelZh: "AI 自动拆解子任务", labelEn: "Break down with AI", keys: ["Shift+A"], scope: "drawer" },
  { id: "drawer-notes", labelZh: "编辑备注", labelEn: "Edit notes", keys: ["E"], scope: "drawer" },
  { id: "ai-new-chat", labelZh: "AI 新建对话", labelEn: "AI: New chat", keys: ["N", "Ctrl/Cmd+Shift+O"], scope: "drawer" },
  { id: "ai-history", labelZh: "AI 切换历史对话", labelEn: "AI: Toggle history", keys: ["H"], scope: "drawer" },
  { id: "ai-dock", labelZh: "AI 切换停靠/浮动", labelEn: "AI: Toggle dock mode", keys: ["D"], scope: "drawer" },
  { id: "settings-search", labelZh: "设置搜索 / AI 聚焦输入框", labelEn: "Settings search / AI focus input", keys: ["/"], scope: "drawer" },

  // Timeline (8)
  { id: "previous-date", labelZh: "上一时间范围（按当前视图步长）", labelEn: "Previous range (by view)", keys: ["J"], scope: "timeline" },
  { id: "next-date", labelZh: "下一时间范围（按当前视图步长）", labelEn: "Next range (by view)", keys: ["K"], scope: "timeline" },
  { id: "today", labelZh: "回到现在（切至日视图）", labelEn: "Back to now (Day view)", keys: ["T"], scope: "timeline" },
  { id: "day-view", labelZh: "日视图", labelEn: "Day view", keys: ["D", "1"], scope: "timeline" },
  { id: "three-day-view", labelZh: "三日视图", labelEn: "3-day view", keys: ["2"], scope: "timeline" },
  { id: "week-view", labelZh: "周视图", labelEn: "Week view", keys: ["W", "3"], scope: "timeline" },
  { id: "month-view", labelZh: "月视图", labelEn: "Month view", keys: ["M", "4"], scope: "timeline" },
  { id: "execute", labelZh: "返回执行时间轴", labelEn: "Return to Execute timeline", keys: ["E"], scope: "timeline" },

  // Timer (1)
  { id: "timer-toggle", labelZh: "开始/暂停计时", labelEn: "Start/pause timer", keys: ["Space"], scope: "timer" },
];

const CONTEXTUAL_KEYS = new Set(["↑", "↓", "←", "→", "Enter", "Esc", "Delete", "Backspace", "Alt+1–9"]);

export function shortcutScopeLabel(scope: ShortcutScope, lang: Language): string {
  if (lang === "zh") {
    switch (scope) {
      case "global": return "全局";
      case "chord": return "跳转组合键 (G →)";
      case "navigation": return "键盘导航";
      case "task": return "任务操作";
      case "placement": return "键盘排程（按 S 进入）";
      case "drawer": return "详情与面板";
      case "timeline": return "时间轴与视图";
      case "timer": return "计时";
    }
  }
  switch (scope) {
    case "global": return "Global";
    case "chord": return "Go to (G →)";
    case "navigation": return "Navigation";
    case "task": return "Task actions";
    case "placement": return "Placement mode (S)";
    case "drawer": return "Details & panels";
    case "timeline": return "Timeline & views";
    case "timer": return "Timer";
  }
}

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

export function getChordShortcuts(leader: string, shortcuts: ShortcutDefinition[] = SHORTCUTS): ShortcutDefinition[] {
  const prefix = `${leader.toUpperCase()} THEN `;
  return shortcuts.filter((shortcut) =>
    shortcut.scope === "chord" && shortcut.keys.some((combo) => combo.toUpperCase().startsWith(prefix)),
  );
}

export function normalizeShortcutKey(event: Pick<KeyboardEvent, "key" | "code" | "shiftKey">): string {
  const code = event.code || "";
  if (code === "Backslash") return "\\";
  if (code === "BracketLeft") return "[";
  if (code === "BracketRight") return "]";
  if (code === "Slash") return event.shiftKey ? "?" : "/";
  if (code === "Period") return ".";
  if (code === "Comma") return ",";
  if (code === "Digit3" && event.shiftKey) return "#";
  const key = event.key || "";
  if ((key === "Process" || key.length !== 1 || key.charCodeAt(0) > 127) && code) {
    if (/^Key([A-Z])$/.test(code)) return event.shiftKey ? code[3] : code[3].toLowerCase();
    if (/^(?:Digit|Numpad)([0-9])$/.test(code)) return code.slice(-1);
  }
  return key;
}

export function matchChordShortcut(
  leader: string,
  event: KeyboardEvent,
  shortcuts: ShortcutDefinition[] = SHORTCUTS,
): ShortcutDefinition | null {
  if (event.defaultPrevented || event.isComposing || (event.keyCode === 229 && !event.code)) return null;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  const rawKey = normalizeShortcutKey(event);
  const key = rawKey.length === 1 ? rawKey.toUpperCase() : rawKey.toUpperCase();
  const prefix = `${leader.toUpperCase()} THEN `;
  return shortcuts.find((shortcut) =>
    shortcut.scope === "chord" && shortcut.keys.some((combo) => {
      const upper = combo.toUpperCase();
      return upper.startsWith(prefix) && upper.slice(prefix.length) === key;
    }),
  ) || null;
}

const REPEATABLE_SHORTCUT_IDS = new Set(["previous-date", "next-date", "task-duration-dec", "task-duration-inc"]);

export function matchShortcut(event: KeyboardEvent, shortcuts: ShortcutDefinition[] = SHORTCUTS): ShortcutDefinition | null {
  if (event.defaultPrevented || event.isComposing) return null;
  const typing = isTypingContext(event.target);
  if (event.keyCode === 229 && (typing || !event.code)) return null;
  const rawKey = normalizeShortcutKey(event);
  const searchInText = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && rawKey.toUpperCase() === "K";
  if (typing && !searchInText) return null;
  const key = rawKey.length === 1 ? rawKey.toUpperCase() : rawKey;
  const hasPrimary = event.ctrlKey || event.metaKey;
  return shortcuts.find((shortcut) => {
    if (shortcut.scope === "chord" || shortcut.scope === "placement" || shortcut.scope === "drawer") return false;
    if (event.repeat && !REPEATABLE_SHORTCUT_IDS.has(shortcut.id)) return false;
    return shortcut.keys.some((combo) => {
      if (CONTEXTUAL_KEYS.has(combo)) return false;
      if (combo === "Ctrl/Cmd+Shift+Z") return hasPrimary && event.shiftKey && !event.altKey && !event.repeat && key === "Z";
      if (combo === "Ctrl/Cmd+Z") return hasPrimary && !event.shiftKey && !event.altKey && !event.repeat && key === "Z";
      if (combo === "Ctrl/Cmd+K") return hasPrimary && !event.shiftKey && !event.altKey && !event.repeat && key === "K";
      if (combo === "Ctrl/Cmd+,") return hasPrimary && !event.altKey && !event.shiftKey && !event.repeat && rawKey === ",";
      if (combo === "Shift+S") return !hasPrimary && !event.altKey && event.shiftKey && key === "S";
      if (combo === "Shift+D") return !hasPrimary && !event.altKey && event.shiftKey && key === "D";
      if (combo.toUpperCase() === "SPACE") {
        return !hasPrimary && !event.altKey && !event.shiftKey && !isInteractiveControl(event.target) && (rawKey === " " || key.toUpperCase() === "SPACE");
      }
      if (combo === "?") {
        return !hasPrimary && !event.altKey && rawKey === "?";
      }
      return !hasPrimary && !event.altKey && !event.shiftKey && combo.toUpperCase() === key.toUpperCase();
    });
  }) || null;
}

export function getShortcutById(id: string, shortcuts: ShortcutDefinition[] = SHORTCUTS): ShortcutDefinition | undefined {
  return shortcuts.find((shortcut) => shortcut.id === id);
}

export function isVoiceTriggerKey(event: KeyboardEvent, shortcut = "Alt+N"): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  const k = shortcut.split("+").pop()?.trim().toLowerCase() || "n";
  const expectedCode = k === "space" ? "Space" : k.length === 1 ? `Key${k.toUpperCase()}` : "";
  return event.key.toLowerCase() === k || (Boolean(expectedCode) && event.code === expectedCode);
}

export function shortcutTooltipAttrs(label: string, combo?: string, shortcutId?: string) {
  return {
    "data-shortcut-tip": label,
    "data-shortcut-keys": combo || undefined,
    "data-shortcut-id": shortcutId || undefined,
  };
}
