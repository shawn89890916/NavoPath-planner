const test = require("node:test");
const assert = require("node:assert/strict");
const { DESKTOP_PRODUCT_NAME, WINDOWS_APP_USER_MODEL_ID, applyWindowsTaskbarBrand, repairInstalledToastShortcut } = require("./desktop-brand.cjs");
const { build } = require("../package.json");

const executable = "C:\\Program Files\\NavoPath\\NavoPath.exe";
const customIcon = "C:\\Profiles\\NavoPath\\desktop-icon.ico";
const clsid = "{dbcea1f8-b5ec-4acb-8497-f7ca4bd255ad}";

test("runtime uses the existing NSIS app ID, name and executable identity", () => {
  assert.equal(build.appId, WINDOWS_APP_USER_MODEL_ID);
  for (const name of [build.productName, build.win.executableName, build.nsis.shortcutName, build.nsis.uninstallDisplayName]) {
    assert.equal(name, DESKTOP_PRODUCT_NAME);
  }
  assert.equal(WINDOWS_APP_USER_MODEL_ID, "com.local.admission.goal.calendar");
});

test("taskbar surfaces share the same tooltip and relaunch identity without replacing the custom icon", () => {
  const actual = {};
  const win = {
    setThumbnailToolTip: text => { actual.tooltip = text; },
    setAppDetails: options => { actual.details = options; },
  };
  applyWindowsTaskbarBrand(win, { platform: "linux", executable, iconPath: customIcon });
  assert.deepEqual(actual, {});
  applyWindowsTaskbarBrand(win, { platform: "win32", executable, iconPath: customIcon });
  assert.deepEqual(actual, {
    tooltip: "NavoPath",
    details: {
      appId: WINDOWS_APP_USER_MODEL_ID,
      appIconPath: customIcon,
      appIconIndex: 0,
      relaunchDisplayName: "NavoPath",
      relaunchCommand: `"${executable}"`,
    },
  });
  applyWindowsTaskbarBrand(win, { platform: "win32", executable, developmentEntry: "C:\\dev space\\workspace" });
  assert.equal(actual.details.relaunchCommand, `"${executable}" "C:\\dev space\\workspace"`);
  assert.equal(actual.details.appIconPath, undefined);
});

function setup(link) {
  const calls = [];
  return {
    calls,
    platform: "win32",
    executable,
    portable: "",
    app: {
      isPackaged: true,
      toastActivatorCLSID: clsid,
      getPath: () => "C:\\Profile\\AppData\\Roaming",
      setToastActivatorCLSID: value => calls.push(["activate", value]),
    },
    shell: {
      readShortcutLink: file => {
        calls.push(["read", file]);
        if (!link) throw new Error("Shortcut missing");
        return link;
      },
      writeShortcutLink: (...args) => { calls.push(["write", ...args]); return true; },
    },
  };
}

test("repairs only the installed NavoPath Start Menu link before the first toast", () => {
  const env = setup({ target: executable.toUpperCase(), appUserModelId: "electron.app.Electron", icon: customIcon });
  assert.equal(repairInstalledToastShortcut(env), true);
  const shortcut = "C:\\Profile\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\NavoPath.lnk";
  assert.deepEqual(env.calls, [
    ["read", shortcut],
    ["write", shortcut, "update", { target: executable.toUpperCase(), appUserModelId: WINDOWS_APP_USER_MODEL_ID, toastActivatorClsid: clsid }],
  ]);
});

test("does not rewrite healthy links, unrelated shortcuts, or portable builds", () => {
  const healthy = setup({ target: executable, appUserModelId: WINDOWS_APP_USER_MODEL_ID, toastActivatorClsid: clsid });
  assert.equal(repairInstalledToastShortcut(healthy), false);
  assert.deepEqual(healthy.calls.map(([operation]) => operation), ["read", "activate"]);
  const unrelated = setup({ target: "C:\\Other\\electron.exe" });
  assert.equal(repairInstalledToastShortcut(unrelated), false);
  assert.equal(unrelated.calls.length, 1);
  const portable = setup({ target: executable });
  assert.equal(repairInstalledToastShortcut({ ...portable, portable: "NavoPath-Portable.exe" }), false);
  assert.deepEqual(portable.calls, []);
  assert.equal(repairInstalledToastShortcut(setup(null)), false);
});
