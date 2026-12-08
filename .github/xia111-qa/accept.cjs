const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { _electron } = require(path.join(process.env.XIA_TOOLS, "node_modules/playwright"));

const stage = process.argv[2];
const expected = process.env.XIA_EXPECT_VERSION;
const hasPresets = expected === "2.0.0-beta.39";
const marker = "xia111-upgrade-fixture";
const executablePath = process.env.XIA_EXECUTABLE;
const profile = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, "xia111-profile-"));
const evidence = path.join(process.env.RUNNER_TEMP, "xia111-evidence");
fs.mkdirSync(evidence, { recursive: true });

async function launch(version) {
  const app = await _electron.launch({ executablePath, args: ["--user-data-dir=" + profile], timeout: 45_000 });
  try {
    const loaded = await app.evaluate(({ app }) => ({ version: app.getVersion(), packaged: app.isPackaged, profile: app.getPath("userData") }));
    console.log("Installed build", loaded.version);
    assert.equal(loaded.version, version);
    assert.equal(loaded.packaged, true);
    assert.equal(path.resolve(loaded.profile).toLowerCase(), path.resolve(profile).toLowerCase());
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}

async function simulateUserConfirmation(app, log) {
  await app.evaluate(({ dialog }) => {
    const showMessageBox = dialog.showMessageBox.bind(dialog);
    dialog.showMessageBox = (...args) => {
      const options = args.at(-1);
      if (options.buttons?.[0] === "Update now" || options.buttons?.[0] === "确认更新") {
        console.log("XIA111 confirmed offered Beta", options.message);
        return Promise.resolve({ response: 0, checkboxChecked: false });
      }
      return showMessageBox(...args);
    };
  });
  const process = app.process();
  process.stdout?.on("data", chunk => fs.appendFileSync(log, chunk));
  process.stderr?.on("data", chunk => fs.appendFileSync(log, chunk));
  const exited = new Promise(resolve => process.once("exit", resolve));
  return { exited };
}

async function upgrade() {
  const app = await launch(process.env.XIA_INSTALL_VERSION);
  const log = path.join(evidence, "upgrade.log");
  const { exited } = await simulateUserConfirmation(app, log);
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.desktopApi?.checkForUpdates);
  await page.evaluate((key) => localStorage.setItem(key, "saved-before-update"), marker);
  assert.equal(await page.evaluate(() => window.desktopApi.getAcceptBetaUpdates()), false);
  await page.evaluate(async () => {
    await window.desktopApi.setAcceptBetaUpdates(true);
    void window.desktopApi.checkForUpdates();
  });
  try {
    const result = await Promise.race([exited, delay(150_000, "timeout", { ref: false })]);
    assert.notEqual(result, "timeout", "The updater did not download, install and quit");
    assert.match(fs.readFileSync(log, "utf8"), /XIA111 confirmed offered Beta/);
    await delay(14_000);
    // The installer launches a fresh instance. Close it on this disposable runner
    // so Playwright can verify the updated executable with the same profile.
    try { execFileSync("taskkill", ["/IM", "NavoPath.exe", "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch {}
  } catch (error) {
    await app.close().catch(() => {});
    throw error;
  }
}

async function workspace(app) {
  const page = await app.firstWindow();
  await page.waitForURL(url => url.protocol === "file:");
  const url = new URL(page.url());
  assert.match(url.pathname, /app\.asar\/dist\/index\.html/);
  url.searchParams.set("preview", "local");
  await page.goto(url.href);
  await page.evaluate(() => localStorage.setItem("planner-preview-settings", JSON.stringify({
    language: "en", theme: "light", surfaceStyle: "flat", workspaceGuideStep: "done",
    proactiveAssistantEnabled: false, autoLocalBackupEnabled: false,
  })));
  await page.reload();
  await page.locator(".df-app").waitFor();
  assert.equal((await page.evaluate(() => window.plannerApi.getAuthState())).mode, "local");
  return page;
}

async function openThemes(page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  const disclosure = page.locator("summary").filter({ hasText: "Community themes" });
  if (!(await disclosure.evaluate(el => el.parentElement.open))) await disclosure.click();
}

async function installTheme(page) {
  await openThemes(page);
  if (stage === "candidate") {
    await page.locator('input[type="file"][aria-label="Import extension package"]').setInputFiles(process.env.XIA_PACKAGE_FILE);
  } else {
    await page.getByRole("button", { name: "Browse market", exact: true }).first().click();
    await page.getByRole("button", { name: "View Liquid Glass", exact: true }).click();
    await page.getByRole("button", { name: "Install", exact: true }).click();
    await page.getByRole("button", { name: "Manage installed", exact: true }).click();
  }
  const select = page.getByRole("combobox", { name: "Current theme", exact: true });
  await select.locator("option").filter({ hasText: "Liquid Glass" }).waitFor({ state: "attached" });
  await select.selectOption({ label: "Liquid Glass" });
  if (hasPresets) {
    const style = page.getByRole("combobox", { name: /Glass style/ });
    await style.selectOption("paper");
    await page.waitForFunction(() => document.documentElement.dataset.navopathThemePreset === "paper");
    await style.selectOption("frost");
    await page.waitForFunction(() => document.documentElement.dataset.navopathThemePreset === "frost");
  }
  await page.waitForFunction(() => document.documentElement.dataset.navopathThemeEngine === "liquid-glass");
  await page.keyboard.press("Escape");
  await page.locator(".df-settings-content").waitFor({ state: "hidden" });
}

async function capture(page, name) {
  const shot = await page.evaluate(() => ({
    layout: document.querySelector(".df-app")?.dataset.workspaceLayout,
    engine: document.documentElement.dataset.navopathThemeEngine,
    preset: document.documentElement.dataset.navopathThemePreset,
    width: innerWidth, height: innerHeight, canvas: document.querySelectorAll("canvas[data-glass-canvas]").length,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  await page.screenshot({ path: path.join(evidence, name + ".png") });
  console.log(name, JSON.stringify(shot));
  return shot;
}

async function verify() {
  if (stage === "upgrade") await upgrade();
  const app = await launch(expected);
  try {
    if (stage === "upgrade") {
      const after = await app.firstWindow();
      await after.waitForURL(url => url.protocol === "file:");
      await after.waitForFunction(() => window.desktopApi?.getAcceptBetaUpdates);
      assert.equal(await after.evaluate((key) => localStorage.getItem(key), marker), "saved-before-update");
      assert.equal(await after.evaluate(() => window.desktopApi.getAcceptBetaUpdates()), true);
    }
    const page = await workspace(app);
    page.setDefaultTimeout(15_000);
    assert.equal((await capture(page, "main-flat")).canvas, 0);
    await installTheme(page);
    await page.locator("canvas[data-glass-canvas]").first().waitFor({ state: "attached" });
    const main = await capture(page, "main-glass");
    if (hasPresets) assert(main.canvas <= 12, "Main workspace canvas budget");
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.navopathThemeEngine === "liquid-glass");
    if (hasPresets) assert.equal(await page.evaluate(() => document.documentElement.dataset.navopathThemePreset), "frost");
    const widgetWait = app.waitForEvent("window", { predicate: window => !window.url().includes("dock-handle") });
    await page.evaluate(() => window.desktopApi.widget.open());
    const widget = await widgetWait;
    await widget.locator(".df-widget-root").waitFor();
    await widget.waitForFunction(() => document.documentElement.dataset.navopathThemeEngine === "liquid-glass");
    await capture(widget, "widget");
    const popoverWait = app.waitForEvent("window");
    await page.evaluate(() => window.desktopApi.widget.togglePopover());
    const popover = await popoverWait;
    await popover.locator(".df-widget-popover-root").waitFor();
    await popover.locator(".df-widget-mode-switch canvas[data-glass-canvas]").waitFor({ state: "attached" });
    await delay(500);
    await capture(popover, "widget-controls");
    await page.evaluate(() => window.desktopApi.widget.close());

    await page.getByRole("button", { name: "Choose a Dock side", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Dock to right edge", exact: true }).click();
    const handle = await app.waitForEvent("window", { predicate: item => item.url().includes("dock-handle.html"), timeout: 4000 })
      .catch(() => app.windows().find(item => item.url().includes("dock-handle.html")));
    assert(handle, "Native Dock edge handle missing");
    const cursor = await app.evaluate(({ BrowserWindow, screen }) => {
      const window = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes("dock-handle.html"));
      const bounds = window.getBounds();
      const { bounds: display, workArea } = screen.getDisplayMatching(bounds);
      return screen.dipToScreenPoint({ x: display.x + display.width - 16, y: workArea.y + Math.round(workArea.height * 0.22) });
    });
    const moveCursor = path.join(__dirname, "cursor.ps1");
    execFileSync("pwsh.exe", ["-NoProfile", "-File", moveCursor, "-X", String(cursor.x), "-Y", String(cursor.y)], { windowsHide: true });
    await handle.getByRole("button").click();
    await page.waitForFunction(() => document.querySelector(".df-app")?.dataset.workspaceLayout === "dock-right");
    assert.equal(await page.evaluate(() => window.desktopApi.dockWindow.getSide()), "right");
    await capture(page, "right-dock");
  } finally {
    await app.close();
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });

