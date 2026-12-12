// Adapt an isolated, tagged desktop checkout to the website's existing demo URLs.
// This only runs against the throwaway CI checkout, not the product source branch.
import { execFileSync } from "node:child_process";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const release = JSON.parse(await readFile(path.join(root, "deploy/beta-app-release.json"), "utf8"));
const source = path.join(root, ".wrangler", "beta-app-source");
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: source, encoding: "utf8" }).trim();
const version = JSON.parse(await readFile(path.join(source, "package.json"), "utf8")).version;
if (commit !== release.sha || `v${version}` !== release.tag) throw new Error("Beta workspace source does not match the pinned desktop release");
const actualIcon = await readFile(path.join(source, "public/navopath-icon.png"));
for (const icon of ["public/navopath-icon.png", "public/icon.png"]) {
  if (!actualIcon.equals(await readFile(path.join(root, icon)))) throw new Error(`${icon} is out of sync with the pinned desktop app`);
}

async function adapt(file, entries) {
  const target = path.join(source, file);
  let text = await readFile(target, "utf8");
  for (const [before, after] of entries) {
    if (text.split(before).length !== 2) throw new Error(`Update the beta routing adapter for ${file}: cannot uniquely match ${before}`);
    text = text.replace(before, after);
  }
  await writeFile(target, text);
}

await adapt("src/siteEntry.tsx", [
  ['const demo = productFeature(window.location.pathname, "product-demo");', `const previewPath = window.location.pathname.slice("/beta".length);
const demo = productFeature(
  /^\\/product-demo\\/workspace\\/?$/.test(previewPath) ? "/product-demo/planning" : previewPath,
  "product-demo"
);`],
  ['    installProductDemo(demo);', `    installProductDemo(demo);
    document.documentElement.dataset.navopathDesktopRelease = ${JSON.stringify(release.tag)};`],
]);
await adapt("src/workspaceEnvironment.ts", [
  ['window.location.pathname.startsWith("/product-demo/")', 'window.location.pathname.startsWith("/beta/product-demo/")'],
]);
await copyFile(path.join(root, "src/productDemoPageScroll.ts"), path.join(source, "src/productDemoPageScroll.ts"));
for (const file of ["BetaTimelineControls.tsx", "betaShowcaseData.ts", "beta-workspace-controls.css"]) {
  await copyFile(path.join(root, "deploy/beta-workspace", file), path.join(source, "src", file));
}
await adapt("src/main.tsx", [
  ['import "./app.css";', 'import "./app.css";\nimport BetaTimelineHint from "./BetaTimelineControls";'],
  ['const localStorage = getWorkspaceStorage();', 'const localStorage = getWorkspaceStorage();\nconst betaShowcaseHome = document.documentElement.classList.contains("product-demo-beta-home");'],
  ['  function handleWidgetAction(action: WidgetAction) {\n    if (!timerOwnerRef.current?.isOwner())', '  function handleWidgetAction(action: WidgetAction) {\n    if (!betaShowcaseHome && !timerOwnerRef.current?.isOwner())'],
  ['  const advanceWidgetTimerNow = useCallback((now = Date.now()) => {\n    if (!timerOwnerRef.current?.isOwner()) return;', '  const advanceWidgetTimerNow = useCallback((now = Date.now()) => {\n    if (!betaShowcaseHome && !timerOwnerRef.current?.isOwner()) return;'],
  ['    if (!timerExtensionsReady || !widgetTimerRuntime.running) return;', '    if ((!timerExtensionsReady && !betaShowcaseHome) || !widgetTimerRuntime.running) return;'],
  ['      showWorkspaceSystemNotification(descriptor);', '      if (!betaShowcaseHome) showWorkspaceSystemNotification(descriptor);'],
  ['        const countdownTargetAt = action.mode === "countdown" ? selection?.endAt : undefined;', '        const countdownTargetAt = action.mode === "countdown" && !betaShowcaseHome ? selection?.endAt : undefined;'],
  ['        const scheduleEnd = selection?.endAt;\n        if (scheduleEnd && scheduleEnd > now) runtime = createDeadlineAlignedTimerRuntime(action.mode', '        const scheduleEnd = betaShowcaseHome ? undefined : selection?.endAt;\n        if (scheduleEnd && scheduleEnd > now) runtime = createDeadlineAlignedTimerRuntime(action.mode'],
  ['import BetaTimelineHint from "./BetaTimelineControls";', 'import BetaTimelineHint from "./BetaTimelineControls";\nimport { UiCalendarClockIcon as UiBetaCountdownIcon } from "./components/UiIcons";'],
  ['            {brandControl}\n            {!productDemo && <Suspense fallback={null}><ExtensionHeader', `            {brandControl}
            {betaShowcaseHome && <div className="df-extension-header np-beta-app-plugins" role="toolbar" aria-label={lang === "zh" ? "插件" : "Plugins"}>
              <IconButton className="df-extension-header-launcher" label={lang === "zh" ? "番茄钟" : "Pomodoro"} icon={<UiTimerIcon size={20} />} aria-pressed={focusOverlayMode === "pomodoro"} onClick={() => openTimerMode("pomodoro")} />
              <IconButton className="df-extension-header-launcher" label={lang === "zh" ? "倒计时" : "Countdown"} icon={<UiBetaCountdownIcon size={20} />} aria-pressed={focusOverlayMode === "countdown"} onClick={() => openTimerMode("countdown")} />
            </div>}
            {!productDemo && <Suspense fallback={null}><ExtensionHeader`],
  ['{!productDemo && <div className="df-header-right">', '{(!productDemo || betaShowcaseHome) && <div className="df-header-right">'],
  ['{productDemo && !productDemo.story && !productAiPresentation && <aside className="df-product-notes">', '{productDemo && !betaShowcaseHome && !productDemo.story && !productAiPresentation && <aside className="df-product-notes">'],
  ['                      <span className="df-timeline-allday-label">{t(lang, "timeline.allDay")}</span>', '                      <span className="df-timeline-allday-label">{t(lang, "timeline.allDay")}</span>\n                      {betaShowcaseHome && <BetaTimelineHint lang={lang} />}'],
  ['                          <span className="df-timeline-3day-allday-label">{t(lang, "timeline.allDay")}</span>\n                        </div>', '                          <span className="df-timeline-3day-allday-label">{t(lang, "timeline.allDay")}</span>\n                        </div>\n                        {betaShowcaseHome && <BetaTimelineHint lang={lang} />}'],
]);
await adapt("src/productDemoRuntime.ts", [
  ['import "./product-demo.css";', 'import "./product-demo.css";\nimport { installProductDemoPageScroll } from "./productDemoPageScroll";\nimport { createBetaShowcaseData } from "./betaShowcaseData";\nimport { provider as betaPomodoroProvider } from "../plugin-previews/pomodoro/mode";\nimport "./beta-workspace-controls.css";'],
  ['location.pathname.startsWith("/product-demo/")', 'location.pathname.startsWith("/beta/product-demo/")'],
  ['const fullscreen = new URLSearchParams(location.search).get("presentation") === "full";', `const presentation = new URLSearchParams(location.search).get("presentation");
  const fullscreen = presentation === "full";
  const showcaseHome = presentation === "home" && feature === "execute";
  if (showcaseHome) {
    document.documentElement.classList.add("product-demo-beta-home");
    if (!getTimerMode(betaPomodoroProvider.id)) registerTimerMode(betaPomodoroProvider, () => false);
  }
  if (showcaseHome || presentation === "portal") installProductDemoPageScroll(presentation === "portal");`],
  ['let data = createDemoData(language, feature, feature === "execute" ? 2 : 1);',
    'const makeData = () => showcaseHome ? createBetaShowcaseData(language) : createDemoData(language, feature, feature === "execute" ? 2 : 1);\n  let data = makeData();'],
  ['resetSeed: async () => { data = createDemoData(language, feature, feature === "execute" ? 2 : 1); return clone(data); },',
    'resetSeed: async () => { data = makeData(); return clone(data); },'],
  ['ready: () => { if (parent !== window) parent.postMessage({ channel: "navopath-product-demo", type: "ready" }, location.origin); },', `ready: () => {
      if (parent === window) return;
      const selector = feature === "planning" ? ".mode-planning .df-planning:not(.df-planning-loading)" : ".mode-execute .df-timeline-panel";
      const sendReady = () => parent.postMessage({ channel: "navopath-product-demo", type: "ready" }, location.origin);
      if (document.querySelector(selector)) { sendReady(); return; }
      const root = document.getElementById("root");
      if (!root) return;
      const observer = new MutationObserver(() => {
        if (!document.querySelector(selector)) return;
        observer.disconnect();
        sendReady();
      });
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    },`],
]);
await adapt("index.html", [
  ['    <link rel="preconnect" href="https://qplymrkgsnaaamxggwxw.supabase.co" crossorigin />\n', ""],
  ['    <link rel="manifest" href="%BASE_URL%manifest.webmanifest?v=navo-brand-v1" />\n', ""],
  ['    <title>NavoPath — Navigate your next step.</title>', `    <meta name="navopath-desktop-release" content="${release.tag}" />\n    <title>NavoPath Beta</title>`],
]);
console.log(`Prepared browser-only demo from ${release.tag} at ${commit}`);
