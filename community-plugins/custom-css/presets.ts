export interface CssPreset {
  id: string;
  zhName: string;
  enName: string;
  css: string;
}

export interface SelectorGroup {
  zhLabel: string;
  enLabel: string;
  items: string[];
}

export const CSS_PRESETS: readonly CssPreset[] = [
  {
    id: "minimal-toolbar",
    zhName: "极简顶栏（悬停显现）",
    enName: "Minimal toolbar (reveal on hover)",
    css: `[data-navo-region="toolbar"] [data-navo-toolbar-item="builtin:save-status"],
[data-navo-region="toolbar"] [data-navo-toolbar-item="builtin:update-cta"] {
  opacity: 0.25;
  transition: opacity 160ms ease;
}
[data-navo-region="toolbar"]:hover [data-navo-toolbar-item="builtin:save-status"],
[data-navo-region="toolbar"]:hover [data-navo-toolbar-item="builtin:update-cta"],
[data-navo-region="toolbar"]:focus-within [data-navo-toolbar-item="builtin:save-status"],
[data-navo-region="toolbar"]:focus-within [data-navo-toolbar-item="builtin:update-cta"] {
  opacity: 1;
}`,
  },
  {
    id: "compact-task-rows",
    zhName: "紧凑高密度任务行",
    enName: "Compact task rows",
    css: `[data-navo-region="task-pane"] .df-task-card {
  padding-block: 5px;
  gap: 6px;
}
[data-navo-region="task-pane"] .df-candidate-list {
  gap: 4px;
}`,
  },
  {
    id: "ruled-timeline-paper",
    zhName: "强化纸质时间轴横格",
    enName: "Stronger ruled timeline lines",
    css: `[data-navo-region="timeline-pane"] .df-slot.hour {
  border-top-color: color-mix(in srgb, var(--text-main) 14%, transparent);
}
[data-navo-region="timeline-pane"] .df-slot.hour.major {
  border-top-color: color-mix(in srgb, var(--text-main) 24%, transparent);
}`,
  },
  {
    id: "hide-save-status",
    zhName: "隐藏保存状态文字",
    enName: "Hide save status text",
    css: `[data-navo-toolbar-item="builtin:save-status"] {
  display: none;
}`,
  },
  {
    id: "icon-stroke-tune",
    zhName: "纤细图标描边示例",
    enName: "Fine icon stroke tuning",
    css: `:root {
  --np-icon-stroke-width: 1.45;
  --np-icon-linecap: round;
}
[data-navo-icon="ui.settings"] {
  color: var(--accent-active);
}`,
  },
];

export const SELECTOR_GROUPS: readonly SelectorGroup[] = [
  {
    zhLabel: "布局区域",
    enLabel: "Layout regions",
    items: [
      `[data-navo-region="toolbar"]`,
      `[data-navo-region="workspace"]`,
      `[data-navo-region="task-pane"]`,
      `[data-navo-region="timeline-pane"]`,
      `[data-navo-region="workspace-overlay"]`,
      `[data-navo-region="ai-panel"]`,
      `[data-navo-region="mobile-dock"]`,
      `[data-task-pane-side="right"]`,
    ],
  },
  {
    zhLabel: "工具栏项",
    enLabel: "Toolbar items",
    items: [
      `[data-navo-toolbar-item="builtin:save-status"]`,
      `[data-navo-toolbar-item="builtin:search"]`,
      `[data-navo-toolbar-item="builtin:notifications"]`,
      `[data-navo-toolbar-item="builtin:settings"]`,
      `[data-navo-toolbar-item="builtin:activity-history"]`,
      `[data-navo-toolbar-item="builtin:task-pane-side"]`,
    ],
  },
  {
    zhLabel: "图标令牌",
    enLabel: "Icon tokens",
    items: [
      `--np-icon-stroke-width`,
      `--np-icon-linecap`,
      `[data-navo-icon="ui.settings"]`,
      `[data-navo-icon="ui.plus"]`,
    ],
  },
  {
    zhLabel: "设计令牌",
    enLabel: "Design tokens",
    items: [
      `--bg-app`,
      `--surface-main`,
      `--surface-card`,
      `--surface-raised`,
      `--text-main`,
      `--text-muted`,
      `--accent-active`,
      `--radius-card`,
    ],
  },
];
