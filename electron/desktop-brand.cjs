const path = require("node:path");

const DESKTOP_PRODUCT_NAME = "NavoPath";
// Keep the shipping installer identity: changing it splits Windows shortcuts,
// pins, notification preferences and installation history into two apps.
const WINDOWS_APP_USER_MODEL_ID = "com.local.admission.goal.calendar";
const CLSID = /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i;

function applyWindowsTaskbarBrand(win, {
  iconPath, platform = process.platform, executable = process.execPath, developmentEntry,
} = {}) {
  if (platform !== "win32") return;
  win.setThumbnailToolTip?.(DESKTOP_PRODUCT_NAME);
  win.setAppDetails?.({
    appId: WINDOWS_APP_USER_MODEL_ID,
    ...(iconPath ? { appIconPath: iconPath, appIconIndex: 0 } : {}),
    relaunchDisplayName: DESKTOP_PRODUCT_NAME,
    relaunchCommand: `"${executable}"${developmentEntry ? ` "${developmentEntry}"` : ""}`,
  });
}

function repairInstalledToastShortcut({ app, shell, platform = process.platform, executable = process.execPath, portable = process.env.PORTABLE_EXECUTABLE_FILE }) {
  if (platform !== "win32" || !app.isPackaged || portable) return false;
  // NSIS creates the link. Repair only that installed app's existing link;
  // never create a new shortcut, touch other targets, or rewrite user artwork.
  try {
    const shortcut = path.win32.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", `${DESKTOP_PRODUCT_NAME}.lnk`);
    const link = shell.readShortcutLink(shortcut);
    if (typeof link.target !== "string" || path.win32.normalize(link.target).toLowerCase() !== path.win32.normalize(executable).toLowerCase()) return false;
    const hasClsid = CLSID.test(link.toastActivatorClsid ?? "");
    const toastActivatorClsid = hasClsid ? link.toastActivatorClsid : app.toastActivatorCLSID;
    if (hasClsid) app.setToastActivatorCLSID?.(toastActivatorClsid);
    if (link.appUserModelId === WINDOWS_APP_USER_MODEL_ID && hasClsid) return false;
    return shell.writeShortcutLink(shortcut, "update", {
      target: link.target,
      appUserModelId: WINDOWS_APP_USER_MODEL_ID,
      ...(CLSID.test(toastActivatorClsid ?? "") ? { toastActivatorClsid } : {}),
    });
  } catch {
    // A missing/inaccessible shortcut must not prevent startup or app use.
    return false;
  }
}

module.exports = { DESKTOP_PRODUCT_NAME, WINDOWS_APP_USER_MODEL_ID, applyWindowsTaskbarBrand, repairInstalledToastShortcut };
