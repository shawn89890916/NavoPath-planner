function widgetContextMenu(options, choose, showMain) {
  const t = (zh, en) => options?.zh === true ? zh : en;
  const modes = [
    ["stopwatch", t("正计时", "Stopwatch")],
    ["pomodoro", t("番茄钟", "Pomodoro")],
    ["countdown", t("倒计时", "Countdown")],
  ].filter(([mode]) => Array.isArray(options?.modes) && options.modes.includes(mode));
  return [
    { label: t("置顶", "Always on top"), type: "checkbox", checked: options?.top === true, click: () => choose("pin") },
    ...modes.map(([mode, label]) => ({
      label, type: "radio", checked: options.mode === mode, click: () => choose(mode),
    })),
    { label: t("重置计时", "Reset timer"), click: () => choose("reset") },
    { type: "separator" },
    { label: t("打开主窗口", "Open main window"), click: () => showMain() },
    { label: t("隐藏小组件", "Hide widget"), click: () => choose("hide") },
  ];
}
module.exports = { widgetContextMenu };
