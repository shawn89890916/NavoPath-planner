const { DESKTOP_PRODUCT_NAME } = require("./desktop-brand.cjs");
const { resolveDevAppUrl } = require("./renderer-security.cjs");

const DEFAULT_COMPACT_WIDTH = 420;
const DEFAULT_COMPACT_HEIGHT = 760;
const MIN_COMPACT_WIDTH = 360;
const MIN_COMPACT_HEIGHT = 560;
const WINDOW_MARGIN = 16;

function compactWindowPosition(workArea) {
  const width = Math.min(DEFAULT_COMPACT_WIDTH, Math.max(MIN_COMPACT_WIDTH, workArea.width - WINDOW_MARGIN * 2));
  const height = Math.min(DEFAULT_COMPACT_HEIGHT, Math.max(MIN_COMPACT_HEIGHT, workArea.height - WINDOW_MARGIN * 2));
  return {
    x: Math.round(workArea.x + workArea.width - width - WINDOW_MARGIN),
    y: Math.round(workArea.y + Math.max(WINDOW_MARGIN, (workArea.height - height) / 2)),
    width,
    height,
  };
}

function createCompactWindowService(deps) {
  let compactWindow = null;
  let registered = false;
  const platform = deps.platform ?? process.platform;

  function applyAlwaysOnTop(win, enabled) {
    if (platform === "darwin" && enabled) win.setAlwaysOnTop(true, "floating");
    else win.setAlwaysOnTop(Boolean(enabled));
  }

  function open(options = {}) {
    const alwaysOnTop = options.alwaysOnTop !== false;
    if (compactWindow && !compactWindow.isDestroyed()) {
      if (deps.showDock?.(compactWindow)) return compactWindow;
      applyAlwaysOnTop(compactWindow, alwaysOnTop);
      compactWindow.show();
      compactWindow.focus();
      return compactWindow;
    }

    const bounds = compactWindowPosition(deps.screen.getPrimaryDisplay().workArea);
    compactWindow = new deps.BrowserWindow({
      ...bounds,
      minWidth: MIN_COMPACT_WIDTH,
      minHeight: MIN_COMPACT_HEIGHT,
      title: DESKTOP_PRODUCT_NAME,
      icon: deps.windowIcon || deps.iconPath,
      alwaysOnTop,
      resizable: true,
      autoHideMenuBar: false,
      ...(platform === "win32"
        ? {
            titleBarStyle: "hidden",
            titleBarOverlay: deps.getTitleBarOverlay?.(true) || { color: "#00000000", symbolColor: "#27231E", height: 38 },
          }
        : platform === "darwin"
          ? {
              titleBarStyle: "hiddenInset",
              trafficLightPosition: { x: 12, y: 13 },
            }
          : {}),
      backgroundColor: deps.getBackgroundColor?.() || "#F5F1E8",
      show: false,
      webPreferences: {
        preload: deps.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    if (platform !== "darwin") {
      compactWindow.setMenuBarVisibility?.(false);
      compactWindow.removeMenu?.();
    }
    if (deps.applyWindowIcon) deps.applyWindowIcon(compactWindow, deps.iconPath);
    else deps.setTaskbarBrand?.(compactWindow, deps.iconPath);
    if (platform === "darwin" && alwaysOnTop) applyAlwaysOnTop(compactWindow, true);
    deps.rendererPolicy?.secureWindowNavigation(compactWindow, deps.openExternal);

    const createdWindow = compactWindow;
    const restoredDock = deps.restoreDock?.(createdWindow);
    const useLocalFile = deps.app.isPackaged || (deps.fs.existsSync(deps.localIndexPath) && !deps.env.VITE_DEV_SERVER_URL);
    if (useLocalFile) {
      createdWindow.loadFile(deps.localIndexPath, { query: { compactWindow: "1" } });
    } else {
      createdWindow.loadURL(resolveDevAppUrl(deps.env.VITE_DEV_SERVER_URL, { compactWindow: 1 }).toString());
    }
    createdWindow.once("ready-to-show", () => {
      if (deps.applyWindowIcon) deps.applyWindowIcon(createdWindow, deps.iconPath);
      if (!restoredDock && compactWindow === createdWindow && !createdWindow.isDestroyed()) createdWindow.show();
    });
    createdWindow.on("closed", () => {
      if (compactWindow === createdWindow) compactWindow = null;
    });
    return createdWindow;
  }

  function registerIpc() {
    if (registered) return;
    registered = true;
    const canControl = (event) => typeof deps.canControl !== "function" || deps.canControl(event);
    deps.ipcMain.handle("compact-window:open", (event, options) => {
      if (!canControl(event)) return false;
      open(options);
      return true;
    });
    deps.ipcMain.handle("compact-window:close", (event) => {
      if (!canControl(event)) return false;
      if (compactWindow && !compactWindow.isDestroyed()) compactWindow.close();
      return true;
    });
    deps.ipcMain.handle("compact-window:set-always-on-top", (event, enabled) => {
      if (!canControl(event)) return false;
      if (compactWindow && !compactWindow.isDestroyed()) applyAlwaysOnTop(compactWindow, Boolean(enabled));
      return true;
    });
  }

  return {
    open,
    registerIpc,
    ownsWindow: (win) => win === compactWindow,
    getWindow: () => compactWindow,
  };
}

module.exports = {
  DEFAULT_COMPACT_HEIGHT,
  DEFAULT_COMPACT_WIDTH,
  MIN_COMPACT_HEIGHT,
  MIN_COMPACT_WIDTH,
  compactWindowPosition,
  createCompactWindowService,
};
