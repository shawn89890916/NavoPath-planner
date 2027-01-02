const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DESKTOP_PRODUCT_NAME, WINDOWS_APP_USER_MODEL_ID, WINDOWS_DEV_APP_USER_MODEL_ID, WINDOWS_BRAND_ICON_NAME,
  applyWindowsTaskbarBrand, repairInstalledToastShortcut, repairInstalledTaskbarAndDesktopShortcuts,
  removeConflictingElectronShortcuts,
} = require("./desktop-brand.cjs");
const { build } = require("../package.json");

const executable = "C:\\Program Files\\NavoPath\\NavoPath.exe";
const customIcon = "C:\\Profiles\\NavoPath\\desktop-icon.ico";
const brandIcon = `C:\\Program Files\\NavoPath\\resources\\${WINDOWS_BRAND_ICON_NAME}`;
const oldIcon = "C:\\Program Files\\NavoPath\\resources\\icon.ico";
const clsid = "{dbcea1f8-b5ec-4acb-8497-f7ca4bd255ad}";

test("runtime uses the existing NSIS app ID, name and executable identity", () => {
  assert.equal(build.appId, WINDOWS_APP_USER_MODEL_ID);
  for (const name of [build.productName, build.win.executableName, build.nsis.shortcutName, build.nsis.uninstallDisplayName]) {
    assert.equal(name, DESKTOP_PRODUCT_NAME);
  }
  assert.equal(WINDOWS_APP_USER_MODEL_ID, "com.local.admission.goal.calendar");
  const brandedResource = build.extraResources.find(resource => resource.to === WINDOWS_BRAND_ICON_NAME);
  assert.equal(brandedResource?.from, build.win.icon);
  assert.equal(build.nsis.installerIcon, build.win.icon);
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
  assert.equal(actual.details.appId, WINDOWS_DEV_APP_USER_MODEL_ID);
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
      getPath: name => name === "desktop" ? "D:\\Personal Desktop" : "C:\\Profile\\AppData\\Roaming",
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


test("portable taskbar identity keeps the permanent wrapper and never relies on extracted files", () => {
  let options;
  const win = { setAppDetails: details => { options = details; } };
  const wrapper = "D:\\Portable programs\\NavoPath Toolbox.exe";
  const extracted = "C:\\Users\\AppData\\Local\\Temp\\nar-001\\NavoPath.exe";
  const exists = target => target === wrapper;
  const args = { platform: "win32", executable: extracted, iconPath: brandIcon, portable: wrapper, exists };
  applyWindowsTaskbarBrand(win, args);
  assert.equal(options.relaunchCommand, `"${wrapper}"`);
  assert.equal(options.appIconPath, wrapper);
  assert.equal(options.appIconIndex, 0);
  assert.equal(options.appId, WINDOWS_APP_USER_MODEL_ID);
  applyWindowsTaskbarBrand(win, { ...args, portable: "NavoPath.exe" });
  assert.equal(options.relaunchCommand, `"${extracted}"`);
  assert.equal(options.appIconPath, brandIcon);
  applyWindowsTaskbarBrand(win, { ...args, developmentEntry: "C:\\dev\\app" });
  assert.equal(options.relaunchCommand, `"${extracted}" "C:\\dev\\app"`);
});

test("refreshes the generated Start Menu icon even if its AUMID and CLSID are correct", () => {
  for (const icon of [undefined, executable, oldIcon, "C:\\Tools\\node_modules\\electron\\dist\\electron.exe"]) {
    const env = setup({ target: executable, appUserModelId: WINDOWS_APP_USER_MODEL_ID, toastActivatorClsid: clsid, icon });
    assert.equal(repairInstalledToastShortcut({ ...env, iconPath: brandIcon }), true);
    assert.deepEqual(env.calls.at(-1).slice(2), ["update", {
      target: executable, appUserModelId: WINDOWS_APP_USER_MODEL_ID, toastActivatorClsid: clsid,
      icon: brandIcon, iconIndex: 0,
    }]);
  }
  for (const icon of [brandIcon, customIcon, "C:\\Art\\electron.exe"]) {
    const env = setup({ target: executable, appUserModelId: WINDOWS_APP_USER_MODEL_ID, toastActivatorClsid: clsid, icon });
    assert.equal(repairInstalledToastShortcut({ ...env, iconPath: brandIcon }), false);
  }
});

test("refreshes only the exact installed NavoPath Desktop and classic taskbar links", () => {
  const env = setup({ target: executable, icon: executable, iconIndex: 0, args: "--keep-my-arguments" });
  assert.equal(repairInstalledTaskbarAndDesktopShortcuts({ ...env, iconPath: brandIcon }), 2);
  const writes = env.calls.filter(([type]) => type === "write");
  assert.deepEqual(writes, [
    ["write", "D:\\Personal Desktop\\NavoPath.lnk", "update", { icon: brandIcon, iconIndex: 0 }],
    ["write", "C:\\Profile\\AppData\\Roaming\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar\\NavoPath.lnk", "update", { icon: brandIcon, iconIndex: 0 }],
  ]);

  for (const link of [
    { target: "C:\\Other\\NavoPath.exe", icon: oldIcon },
    { target: "C:\\Users\\AppData\\Local\\Temp\\old-wrapper\\NavoPath.exe", icon: oldIcon },
    { target: executable, icon: customIcon },
    { target: executable, icon: executable, iconIndex: 12 },
    { target: executable, icon: brandIcon },
  ]) {
    const env = setup(link);
    assert.equal(repairInstalledTaskbarAndDesktopShortcuts({ ...env, iconPath: brandIcon }), 0);
    assert.ok(env.calls.every(([operation]) => operation === "read"));
  }
  const portable = setup({ target: executable });
  assert.equal(repairInstalledTaskbarAndDesktopShortcuts({ ...portable, iconPath: brandIcon, portable: "D:\\Fixture.exe" }), 0);
  assert.deepEqual(portable.calls, []);
});

test("removes conflicting Electron shortcuts claiming the production AUMID", () => {
  const startMenu = "C:\\Profile\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs";
  const taskBar = "C:\\Profile\\AppData\\Roaming\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar";
  const files = new Map([
    [`${startMenu}\\Electron.lnk`, { target: "D:\\NavoPath\\node_modules\\electron\\dist\\electron.exe", appUserModelId: WINDOWS_APP_USER_MODEL_ID }],
    [`${startMenu}\\ElectronDev.lnk`, { target: "C:\\Other\\electron.exe", appUserModelId: "electron.app.Electron" }],
    [`${startMenu}\\ElectronCustom.lnk`, { target: "C:\\Other\\app.exe", appUserModelId: WINDOWS_APP_USER_MODEL_ID }],
    [`${taskBar}\\Electron.lnk`, { target: "C:\\Tools\\electron.exe", appUserModelId: WINDOWS_APP_USER_MODEL_ID }],
  ]);
  const removed = [];
  const env = {
    platform: "win32",
    portable: "",
    app: { isPackaged: true, getPath: () => "C:\\Profile\\AppData\\Roaming" },
    shell: { readShortcutLink: (file) => files.get(file) },
    readdir: () => ["Electron.lnk", "ElectronDev.lnk", "ElectronCustom.lnk", "NavoPath.lnk"],
    exists: (file) => file === startMenu || files.has(file),
    unlink: (file) => removed.push(file),
  };
  assert.equal(removeConflictingElectronShortcuts(env), 2);
  assert.deepEqual(removed.sort(), [`${startMenu}\\Electron.lnk`, `${taskBar}\\Electron.lnk`].sort());

  assert.equal(removeConflictingElectronShortcuts({ ...env, platform: "darwin" }), 0);
  assert.equal(removeConflictingElectronShortcuts({ ...env, portable: "D:\\NavoPath-Portable.exe" }), 0);
  assert.equal(removeConflictingElectronShortcuts({ ...env, app: { ...env.app, isPackaged: false } }), 0);
});
