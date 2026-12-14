function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createCrashLoopGuard({ maxCrashes = 2, windowMs = 15_000, now = () => Date.now() } = {}) {
  const crashTimestamps = [];
  return {
    recordCrash() {
      const current = now();
      while (crashTimestamps.length > 0 && current - crashTimestamps[0] > windowMs) {
        crashTimestamps.shift();
      }
      crashTimestamps.push(current);
      return {
        crashCount: crashTimestamps.length,
        shouldAutoReload: crashTimestamps.length <= maxCrashes,
      };
    },
    reset() {
      crashTimestamps.length = 0;
    },
  };
}

function buildSafeModeTarget(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.set("safe-mode", "1");
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function buildRecoveryPageDataUrl({ zh = false, reason = "", reloadUrl, safeModeUrl }) {
  const safeReload = reloadUrl || "";
  const safeMode = safeModeUrl || buildSafeModeTarget(safeReload);
  const title = zh ? "页面加载遇到问题" : "NavoPath could not load cleanly";
  const body = zh
    ? "工作区页面意外中断或未能加载完成。你可以重试打开，或暂时停用插件以安全模式启动。"
    : "The workspace window stopped responding or failed to load. You can retry loading or start with plugins paused.";
  const reloadLabel = zh ? "重新加载" : "Reload";
  const safeLabel = zh ? "停用插件并重启" : "Restart without plugins";
  const reasonBlock = reason
    ? `<p class="reason">${escapeHtml(reason)}</p>`
    : "";

  const html = `<!doctype html>
<html lang="${zh ? "zh-CN" : "en"}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>NavoPath</title>
<style>
  :root { color-scheme: light dark; --bg: #F8F7F3; --card: #FFFFFF; --ink: #1F1E1B; --muted: #6E6A63; --border: #E5E0D5; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #1B1B1A; --card: #242422; --ink: #F1EFEA; --muted: #A6A199; --border: #34332F; }
  }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: var(--bg); color: var(--ink); font-family: system-ui, -apple-system, sans-serif; }
  main { width: min(480px, 100%); padding: 24px; border: 1px solid var(--border); border-radius: 14px; background: var(--card); display: grid; gap: 14px; }
  h1 { margin: 0; font-size: 18px; }
  p { margin: 0; font-size: 13px; line-height: 1.55; color: var(--muted); }
  .reason { font-family: monospace; font-size: 12px; word-break: break-word; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  a { display: inline-block; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--border); text-decoration: none; font-size: 13px; font-weight: 600; color: var(--ink); }
  a.primary { background: var(--ink); color: var(--bg); }
</style>
</head>
<body>
  <main>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(body)}</p>
    ${reasonBlock}
    <div class="actions">
      <a class="primary" href="${escapeHtml(safeReload)}">${escapeHtml(reloadLabel)}</a>
      <a href="${escapeHtml(safeMode)}">${escapeHtml(safeLabel)}</a>
    </div>
  </main>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

module.exports = {
  buildRecoveryPageDataUrl,
  buildSafeModeTarget,
  createCrashLoopGuard,
};
