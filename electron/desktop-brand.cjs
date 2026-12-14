const path = require("node:path");
const fs = require("node:fs");

const DESKTOP_PRODUCT_NAME = "NavoPath";
// A new, stable resource path lets Windows distinguish the approved mark
// from cached icons previously associated with the executable or old ICO.
const WINDOWS_BRAND_ICON_NAME = "navopath-brand-v1.ico";
// Keep the shipping installer identity: changing it splits Windows shortcuts,
// pins, notification preferences and installation history into two apps.
const WINDOWS_APP_USER_MODEL_ID = "com.local.admission.goal.calendar";
const CLSID = /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i;

const normalizeWindowsPath = value => path.win32.normalize(value).toLowerCase();

function applyWindowsTaskbarBrand(win, {
  iconPath, platform = process.platform, executable = process.execPath, developmentEntry,
  portable = process.env.PORTABLE_EXECUTABLE_FILE, exists = fs.existsSync,
} = {}) {
  if (platform !== "win32") return;
  // The portable wrapper has the same approved PE icon. Unlike the inner
  // executable/resources, its path survives shutdown and can be pinned.
  const portableTarget = !developmentEntry && typeof portable === "string" && path.win32.isAbsolute(portable)
    && path.win32.extname(portable).toLowerCase() === ".exe" && exists(portable) ? portable : null;
  const target = portableTarget || executable;
  const relaunchIcon = portableTarget || iconPath;
  win.setThumbnailToolTip?.(DESKTOP_PRODUCT_NAME);
  win.setAppDetails?.({
    appId: WINDOWS_APP_USER_MODEL_ID,
    ...(relaunchIcon ? { appIconPath: relaunchIcon, appIconIndex: 0 } : {}),
    relaunchDisplayName: DESKTOP_PRODUCT_NAME,
    relaunchCommand: `"${target}"${developmentEntry ? ` "${developmentEntry}"` : ""}`,
  });
}

function iconRepair(link, executable, iconPath) {
  if (!iconPath || (typeof link.iconIndex === "number" && link.iconIndex !== 0)) return {};
  const icon = typeof link.icon === "string" && link.icon ? normalizeWindowsPath(link.icon) : "";
  const target = normalizeWindowsPath(executable);
  const dir = path.win32.dirname(target);
  const bundledOld = path.win32.join(dir, "resources", "icon.ico");
  const stockSibling = path.win32.join(dir, "electron.exe");
  // Empty icon locations and explicit NavoPath.exe index 0 are how NSIS creates
  // shortcuts; old internal ICO and a stock Electron runtime are also managed.
  // A separate user-chosen ICO or another index must never be overwritten.
  if (icon && icon !== target && icon !== bundledOld && icon !== stockSibling
      && !icon.endsWith("\\electron\\dist\\electron.exe")) return {};
  return { icon: iconPath, iconIndex: 0 };
}

function repairInstalledToastShortcut({ app, shell, iconPath, platform = process.platform, executable = process.execPath, portable = process.env.PORTABLE_EXECUTABLE_FILE }) {
  if (platform !== "win32" || !app.isPackaged || portable) return false;
  try {
    const shortcut = path.win32.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", `${DESKTOP_PRODUCT_NAME}.lnk`);
    const link = shell.readShortcutLink(shortcut);
    if (typeof link.target !== "string" || normalizeWindowsPath(link.target) !== normalizeWindowsPath(executable)) return false;
    const hasClsid = CLSID.test(link.toastActivatorClsid ?? "");
    const toastActivatorClsid = hasClsid ? link.toastActivatorClsid : app.toastActivatorCLSID;
    if (hasClsid) app.setToastActivatorCLSID?.(toastActivatorClsid);
    const artwork = iconRepair(link, executable, iconPath);
    if (link.appUserModelId === WINDOWS_APP_USER_MODEL_ID && hasClsid && !artwork.icon) return false;
    return shell.writeShortcutLink(shortcut, "update", {
      target: link.target,
      appUserModelId: WINDOWS_APP_USER_MODEL_ID,
      ...(CLSID.test(toastActivatorClsid ?? "") ? { toastActivatorClsid } : {}),
      ...artwork,
    });
  } catch {
    // A missing/inaccessible shortcut must not prevent startup or app use.
    return false;
  }
}

function repairInstalledTaskbarAndDesktopShortcuts({ app, shell, iconPath, platform = process.platform, executable = process.execPath, portable = process.env.PORTABLE_EXECUTABLE_FILE }) {
  if (platform !== "win32" || !app.isPackaged || portable || !iconPath) return 0;
  const candidates = [
    () => path.win32.join(app.getPath("desktop"), `${DESKTOP_PRODUCT_NAME}.lnk`),
    () => path.win32.join(app.getPath("appData"), "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar", `${DESKTOP_PRODUCT_NAME}.lnk`),
  ];
  let repaired = 0;
  for (const resolve of candidates) {
    try {
      const shortcut = resolve();
      const link = shell.readShortcutLink(shortcut);
      if (typeof link.target !== "string" || normalizeWindowsPath(link.target) !== normalizeWindowsPath(executable)) continue;
      const artwork = iconRepair(link, executable, iconPath);
      if (!artwork.icon) continue;
      // "update" preserves the existing target, arguments, pin and other fields.
      if (shell.writeShortcutLink(shortcut, "update", artwork)) repaired += 1;
    } catch {
      // Respect a missing desktop shortcut or a pin managed elsewhere by Windows.
    }
  }
  return repaired;
}

module.exports = {
  DESKTOP_PRODUCT_NAME, WINDOWS_APP_USER_MODEL_ID, WINDOWS_BRAND_ICON_NAME,
  applyWindowsTaskbarBrand, repairInstalledToastShortcut, repairInstalledTaskbarAndDesktopShortcuts,
};
