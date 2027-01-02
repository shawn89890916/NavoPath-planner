const { app, BrowserWindow, globalShortcut, ipcMain, net, safeStorage, session, shell, Tray, Menu, nativeImage, nativeTheme, Notification, screen, dialog, utilityProcess } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { createWidgetWindowService } = require("./widget-window.cjs");
const { createCompactWindowService } = require("./compact-window.cjs");
const { createDockWindowService } = require("./dock-window.cjs");
const { createVoiceHudService } = require("./voice-hud-window.cjs");
const { createRendererPolicy, resolveDevAppUrl } = require("./renderer-security.cjs");
const {
  isSafeSnapshotFileName,
  listSnapshotEntries,
  readSnapshotFile,
  readLatestManagedSnapshot,
  writeManagedSnapshots,
} = require("./snapshot-safety.cjs");
const {
  isAuthStorageKey,
  readAuthStorageFile,
  writeAuthStorageFile,
} = require("./auth-storage-safety.cjs");
const { createExtensionHost, readOfficialPackage } = require("./extension-host.cjs");
const {
  createWidgetIpcPolicy,
  sanitizeWidgetAction,
} = require("./widget-ipc-policy.cjs");
const {
  broadcastToLiveWindows,
  trackTrayIdle,
  createPrimaryWindowRegistry,
  windowFromEvent,
} = require("./window-lifecycle.cjs");
const { loadPublishedFeeds } = require("./published-update-feeds.cjs");
const { createDesktopUpdater } = require("./desktop-updater.cjs");
const { buildMacApplicationMenu, buildMacManualDownloadUrl, createMacTrayImage } = require("./macos-menu.cjs");
const { takePostUpdateNotice } = require("./post-update-notice.cjs");
const { readInstalledHighlights } = require("./update-highlights.cjs");
const {
  DESKTOP_PRODUCT_NAME, WINDOWS_APP_USER_MODEL_ID, WINDOWS_DEV_APP_USER_MODEL_ID, WINDOWS_BRAND_ICON_NAME,
  applyWindowsTaskbarBrand, repairInstalledToastShortcut, repairInstalledTaskbarAndDesktopShortcuts,
  removeConflictingElectronShortcuts, notifyWindowsShellIconChange,
} = require("./desktop-brand.cjs");
const { readAcceptBetaUpdates, writeAcceptBetaUpdates, readSkipAutomaticUpdateChecks, writeSkipAutomaticUpdateChecks, readLowMemoryMode, writeLowMemoryMode, readTrayCloseHintShown, writeTrayCloseHintShown } = require("./device-preferences.cjs");
const { buildRecoveryPageDataUrl, createCrashLoopGuard } = require("./window-recovery.cjs");
const { pathToFileURL } = require("node:url");

process.on("unhandledRejection", (reason) => {
  console.error("[main:unhandledRejection]", reason);
});

// Let Windows integrations open the installed desktop app directly.
if (process.platform === "win32") {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient("navopath", process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient("navopath");
  }
}

// Lazy-loaded: electron-updater is not needed until autoUpdater is configured
let _autoUpdaterModule;
let _autoUpdater;
function getAutoUpdaterModule() {
  if (!_autoUpdaterModule) _autoUpdaterModule = require("electron-updater");
  return _autoUpdaterModule;
}
function getAutoUpdater() {
  if (_autoUpdater) return _autoUpdater;
  const updaterModule = getAutoUpdaterModule();
  const resolvedUpdater = updaterModule?.autoUpdater
    ?? updaterModule?.default?.autoUpdater
    ?? updaterModule?.default
    ?? updaterModule;
  if (!resolvedUpdater || typeof resolvedUpdater.on !== "function") {
    throw new TypeError("electron-updater autoUpdater instance is unavailable");
  }
  _autoUpdater = resolvedUpdater;
  return _autoUpdater;
}

app.setName(DESKTOP_PRODUCT_NAME);
if (process.platform === "win32") app.setAppUserModelId(app.isPackaged ? WINDOWS_APP_USER_MODEL_ID : WINDOWS_DEV_APP_USER_MODEL_ID);
const renderingPreferencesPath = path.join(app.getPath("userData"), "rendering-preferences.json");
const trayCloseHintPath = path.join(app.getPath("userData"), "tray-close-hint.json");
if (process.platform === "win32" && readLowMemoryMode(renderingPreferencesPath)) {
  app.disableHardwareAcceleration();
}
const {
  normalizeThemeSource,
  readThemeSource,
  writeThemeSource,
  resolveWindowBackgroundColor,
  resolveTitleBarOverlayOptions,
  DESKTOP_TITLEBAR_OVERLAY_HEIGHT,
  DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT,
} = require("./theme-preferences.cjs");
const themePreferencesPath = path.join(app.getPath("userData"), "theme-preferences.json");
nativeTheme.themeSource = readThemeSource(themePreferencesPath);

function getBackgroundColor() {
  return resolveWindowBackgroundColor(nativeTheme.shouldUseDarkColors);
}

function getThemeState() {
  return { source: nativeTheme.themeSource, effectiveTheme: nativeTheme.shouldUseDarkColors ? "dark" : "light" };
}

const localIndexPath = app.isPackaged
  ? path.join(app.getAppPath(), "dist", "index.html")
  : path.join(__dirname, "..", "dist", "index.html");
const rendererPolicy = createRendererPolicy({
  localIndexPath,
  devServerUrl: app.isPackaged ? "" : process.env.VITE_DEV_SERVER_URL,
});
function handleTrusted(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    rendererPolicy.assertTrustedSender(event);
    return handler(event, ...args);
  });
}
function onTrusted(channel, listener) {
  ipcMain.on(channel, (event, ...args) => {
    try {
      rendererPolicy.assertTrustedSender(event);
    } catch {
      return;
    }
    listener(event, ...args);
  });
}
const trustedIpcMain = { handle: handleTrusted, on: onTrusted };
const primaryWindowRegistry = createPrimaryWindowRegistry();
function isPrimaryWindowEvent(event) {
  const primaryWindow = primaryWindowRegistry.get();
  return Boolean(primaryWindow && windowFromEvent(BrowserWindow, event) === primaryWindow);
}

const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const updatePreferencesPath = path.join(app.getPath("userData"), "update-preferences.json");
const autoCheckPreferencePath = path.join(app.getPath("userData"), "automatic-update-checks.json");
function readCurrentUpdateHighlights() {
  if (!app.isPackaged) return null;
  try {
    return readInstalledHighlights(fs.readFileSync(path.join(app.getAppPath(), "dist", "navopath-current-update.json"), "utf8"), app.getVersion());
  } catch {
    return null;
  }
}
const isMac = process.platform === "darwin";
const desktopUpdater = createDesktopUpdater({
  isPackaged: app.isPackaged,
  currentVersion: app.getVersion(),
  currentHighlights: readCurrentUpdateHighlights(),
  getUpdater: getAutoUpdater,
  loadPublishedFeeds,
  acceptBetaUpdates: readAcceptBetaUpdates(updatePreferencesPath),
  persistAcceptBetaUpdates: (enabled) => writeAcceptBetaUpdates(updatePreferencesPath, enabled),
  automaticChecks: !readSkipAutomaticUpdateChecks(autoCheckPreferencePath),
  persistAutomaticChecks: (enabled) => writeSkipAutomaticUpdateChecks(autoCheckPreferencePath, !enabled),
  manualDownloadOnly: isMac,
  openManualDownload: isMac
    ? (version) => shell.openExternal(buildMacManualDownloadUrl(version, process.arch))
    : null,
  onState: (updateState) => {
    broadcastToLiveWindows(BrowserWindow.getAllWindows(), "updater:state", updateState);
  },
});

function configureAutoUpdater() {
  if (!app.isPackaged) return;
  const initialTimer = setTimeout(() => void desktopUpdater.check(), 5_000);
  const interval = setInterval(() => void desktopUpdater.check(), UPDATE_INTERVAL_MS);
  initialTimer.unref?.();
  interval.unref?.();
}

function getPaths() {
  const dir = app.getPath("userData");
  return {
    dir,
    authSessionPath: path.join(dir, "auth-session.json"),
    extensionsDir: path.join(dir, "extensions")
  };
}

function validateAuthStorageKey(key) {
  if (!isAuthStorageKey(key)) {
    throw new Error("Invalid authentication storage key.");
  }
}

function readAuthStorage(key) {
  validateAuthStorageKey(key);
  const { authSessionPath } = getPaths();
  const state = readAuthStorageFile(authSessionPath);
  if (!state.ok) return null;
  const stored = state.data;
  const storedValue = stored[key];
  if (typeof storedValue !== "string" || !storedValue) return null;
  if (storedValue.startsWith("plain:")) {
    delete stored[key];
    try { writeAuthStorageFile(authSessionPath, stored); } catch { /* keep the original file */ }
    return null;
  }
  if (!safeStorage.isEncryptionAvailable()) return null;
  try {
    const encryptedValue = storedValue.startsWith("safe:") ? storedValue.slice("safe:".length) : storedValue;
    return safeStorage.decryptString(Buffer.from(encryptedValue, "base64"));
  } catch {
    return null;
  }
}

function writeAuthStorage(key, value) {
  validateAuthStorageKey(key);
  if (typeof value !== "string" || value.length > 1024 * 1024) {
    throw new Error("Invalid authentication storage value.");
  }
  const { dir, authSessionPath } = getPaths();
  fs.mkdirSync(dir, { recursive: true });
  if (!safeStorage.isEncryptionAvailable()) return false;
  let encryptedValue;
  try {
    encryptedValue = `safe:${safeStorage.encryptString(value).toString("base64")}`;
  } catch {
    return false;
  }
  const state = readAuthStorageFile(authSessionPath);
  const stored = state.ok ? state.data : {};
  if (!state.ok && fs.existsSync(authSessionPath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupPath = path.join(dir, `auth-session.corrupt-${stamp}.json`);
    try {
      fs.copyFileSync(authSessionPath, backupPath);
    } catch {
      return false;
    }
    console.warn(`[auth] invalid authentication storage preserved at ${backupPath}`);
  }
  stored[key] = encryptedValue;
  try {
    writeAuthStorageFile(authSessionPath, stored);
    return true;
  } catch {
    return false;
  }
}

function removeAuthStorage(key) {
  validateAuthStorageKey(key);
  const { authSessionPath } = getPaths();
  const state = readAuthStorageFile(authSessionPath);
  if (!state.ok) return;
  const stored = state.data;
  if (!(key in stored)) return;
  delete stored[key];
  writeAuthStorageFile(authSessionPath, stored);
}

const extensionHost = createExtensionHost({ rootDirectory: () => getPaths().extensionsDir, utilityProcess, shell });
const extensionAssetDirectory = !app.isPackaged && process.env.VITE_DEV_SERVER_URL
  ? path.join(__dirname, "..", "public")
  : path.dirname(localIndexPath);

let isQuitting = false;
let tray = null;

function showMainWindow() {
  const win = primaryWindowRegistry.get();
  return (win && dockWindowService.show(win) ? win : primaryWindowRegistry.show()) || createWindow();
}

function resolveDesktopIconPath({ preferIco = process.platform === "win32" } = {}) {
  // Always use the shipped mark. Do not select old files from the profile.
  const icoCandidates = app.isPackaged
    ? [
        path.join(process.resourcesPath || "", WINDOWS_BRAND_ICON_NAME),
        path.join(process.resourcesPath || "", "icon.ico"),
        path.join(app.getAppPath(), "build", "icon.ico"),
      ]
    : [path.join(__dirname, "..", "build", "icon.ico")];
  if (preferIco) {
    const existingIco = icoCandidates.find((candidate) => candidate && fs.existsSync(candidate));
    if (existingIco) return existingIco;
  }
  const pngCandidates = app.isPackaged
    ? [
        path.join(process.resourcesPath || "", "navopath-icon.png"),
        path.join(app.getAppPath(), "dist", "navopath-icon.png"),
      ]
    : [path.join(__dirname, "..", "public", "navopath-icon.png")];
  return pngCandidates.find((candidate) => candidate && fs.existsSync(candidate)) || pngCandidates[pngCandidates.length - 1];
}

function setTaskbarBrand(win, iconPath) {
  applyWindowsTaskbarBrand(win, {
    iconPath: iconPath && fs.existsSync(iconPath) ? iconPath : undefined,
    developmentEntry: process.defaultApp && process.argv[1] ? path.resolve(process.argv[1]) : undefined,
  });
}

function resolveWindowIconImage() {
  try {
    if (process.platform === "win32") {
      const icoPath = resolveDesktopIconPath({ preferIco: true });
      if (icoPath && fs.existsSync(icoPath)) {
        const icoImage = nativeImage.createFromPath(icoPath);
        if (!icoImage.isEmpty()) return icoPath;
      }
    }
    const pngPath = resolveDesktopIconPath({ preferIco: false });
    if (pngPath && fs.existsSync(pngPath)) {
      const pngImage = nativeImage.createFromPath(pngPath);
      if (!pngImage.isEmpty()) return pngImage;
    }
    const icoPath = resolveDesktopIconPath({ preferIco: true });
    if (icoPath && fs.existsSync(icoPath)) {
      const icoImage = nativeImage.createFromPath(icoPath);
      if (!icoImage.isEmpty()) return icoImage;
    }
  } catch { /* fall back to path */ }
  return null;
}

function applyWindowIcon(win, iconPath) {
  if (!win || win.isDestroyed()) return;
  if (process.platform === "win32") {
    const winIcon = resolveWindowIconImage();
    if (winIcon) win.setIcon(winIcon);
    else if (iconPath && fs.existsSync(iconPath)) win.setIcon(iconPath);
    setTaskbarBrand(win, iconPath);
  }
}

function createWindow({ showWhenReady = true } = {}) {
  const existingWin = primaryWindowRegistry.get();
  if (existingWin) return existingWin;
  const iconPath = resolveDesktopIconPath();
  const windowIcon = resolveWindowIconImage();

  const useLocalFile = app.isPackaged || (fs.existsSync(localIndexPath) && !process.env.VITE_DEV_SERVER_URL);

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    title: DESKTOP_PRODUCT_NAME,
    icon: windowIcon || iconPath,
    autoHideMenuBar: false,
    ...(process.platform === "win32"
      ? {
          titleBarStyle: "hidden",
          titleBarOverlay: resolveTitleBarOverlayOptions(nativeTheme.shouldUseDarkColors),
        }
      : isMac
        ? {
            titleBarStyle: "hiddenInset",
            trafficLightPosition: { x: 12, y: 15 },
          }
        : {}),
    backgroundColor: getBackgroundColor(),
    show: false, // Don't show until ready-to-show
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });
  if (!isMac) {
    win.setMenuBarVisibility?.(false);
    win.removeMenu?.();
  }
  if (process.platform === "win32") {
    applyWindowIcon(win, iconPath);
  }
  primaryWindowRegistry.set(win);
  dockWindowService.restore(win, "main");
  const trayIdle = trackTrayIdle(win);
  win.on("show", trayIdle.wake);
  win.once("show", () => applyWindowIcon(win, iconPath));
  win.on("closed", trayIdle.dispose);

  // Show window when content is ready for faster perceived performance
  win.once("ready-to-show", () => {
    applyWindowIcon(win, iconPath);
    if (showWhenReady && !dockWindowService.isDocked(win)) win.show();
  });

  win.on("close", (event) => {
    if (isQuitting) return;
    event.preventDefault();
    win.hide();
    trayIdle.arm();
    if (!readTrayCloseHintShown(trayCloseHintPath)) {
      try { writeTrayCloseHintShown(trayCloseHintPath, true); } catch { /* best-effort flag */ }
      try {
        if (Notification?.isSupported?.()) {
          const zh = app.getLocale().startsWith("zh");
          new Notification({
            title: DESKTOP_PRODUCT_NAME,
            body: zh
              ? "NavoPath 已最小化到托盘继续运行，可在托盘菜单彻底退出。"
              : "NavoPath stays running in the tray. Use the tray menu to quit.",
          }).show();
        }
      } catch { /* ignore notification failures */ }
    }
  });
  win.on("closed", () => primaryWindowRegistry.clear(win));

  const crashGuard = createCrashLoopGuard();
  const targetUrl = useLocalFile
    ? pathToFileURL(localIndexPath).toString()
    : resolveDevAppUrl(process.env.VITE_DEV_SERVER_URL).toString();

  win.webContents.on("render-process-gone", (_e, details) => {
    if (details?.reason === "clean-exit") return;
    console.warn(`[render-process-gone] reason=${details?.reason} exitCode=${details?.exitCode}`);
    const status = crashGuard.recordCrash();
    if (status.shouldAutoReload && !win.isDestroyed()) {
      win.webContents.reloadIgnoringCache();
      return;
    }
    if (!win.isDestroyed()) {
      const zh = app.getLocale().startsWith("zh");
      void win.loadURL(buildRecoveryPageDataUrl({
        zh,
        reason: details?.reason || "crashed",
        reloadUrl: targetUrl,
      }));
    }
  });

  win.webContents.on("did-fail-load", (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    console.error(`[did-fail-load] code=${errorCode} desc=${errorDescription} url=${validatedURL}`);
    if (errorCode === -3 || !isMainFrame || String(validatedURL || "").startsWith("data:") || win.isDestroyed()) return;
    const zh = app.getLocale().startsWith("zh");
    void win.loadURL(buildRecoveryPageDataUrl({
      zh,
      reason: `${errorDescription || "Load failed"} (${errorCode})`,
      reloadUrl: targetUrl,
    }));
  });

  rendererPolicy.secureWindowNavigation(win, (url) => shell.openExternal(url));

  if (useLocalFile) {
    win.loadFile(localIndexPath);
  } else {
    win.loadURL(targetUrl);
  }
  return win;
}

// Single-instance lock: focus existing window instead of launching a duplicate
const desktopAuthInbox = require("./desktop-auth-link.cjs").createDesktopAuthInbox();
desktopAuthInbox.receive(process.argv);
function receiveDesktopAuth(args) {
  const received = desktopAuthInbox.receive(args);
  if (!app.isReady()) return;
  const win = showMainWindow();
  if (received && win && !win.isDestroyed()) win.webContents.send("desktop-auth:ready");
}
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, args) => receiveDesktopAuth(args));
}

if (isMac) {
  app.on("open-url", (event, url) => {
    event.preventDefault();
    receiveDesktopAuth([url]);
  });
}

app.whenReady().then(() => {
  if (isMac) {
    const zh = app.getLocale().startsWith("zh");
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildMacApplicationMenu({
      zh,
      productName: DESKTOP_PRODUCT_NAME,
      onShowMainWindow: () => showMainWindow(),
    })));
  } else {
    Menu.setApplicationMenu(null);
  }
  const brandIcon = path.join(process.resourcesPath || "", WINDOWS_BRAND_ICON_NAME);
  const shortcutOptions = { app, shell, iconPath: fs.existsSync(brandIcon) ? brandIcon : undefined };
  const removedConflicting = removeConflictingElectronShortcuts(shortcutOptions);
  const repairedToast = repairInstalledToastShortcut(shortcutOptions);
  const repairedLinks = repairInstalledTaskbarAndDesktopShortcuts(shortcutOptions);
  if (removedConflicting > 0 || repairedToast || repairedLinks > 0) {
    try {
      const navoShortcut = path.win32.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", `${DESKTOP_PRODUCT_NAME}.lnk`);
      if (fs.existsSync(navoShortcut)) {
        const now = new Date();
        fs.utimesSync(navoShortcut, now, now);
      }
    } catch { /* best-effort timestamp bump */ }
    notifyWindowsShellIconChange();
  }
  // Open the workspace before deferred, non-critical initialization
  const restoreCompactDock = !desktopAuthInbox.hasPending() && dockWindowService.hasSavedMode("compact");
  createWindow({ showWhenReady: !restoreCompactDock });
  if (restoreCompactDock) compactWindowService.open();
  dockWindowService.watchDisplays();
  
  // Defer non-critical initialization to background
  setImmediate(() => {
    voiceHudService.initShortcut();
    createTray();
    configureAutoUpdater();
  });
  
  app.on("activate", () => {
    if (app.isReady()) showMainWindow();
  });
});

function createTray() {
  let iconPath = resolveDesktopIconPath();
  let trayIcon;
  try {
    const loaded = nativeImage.createFromPath(iconPath);
    if (!loaded.isEmpty()) {
      trayIcon = process.platform === "win32" && iconPath.endsWith(".ico") && fs.existsSync(iconPath)
        ? iconPath
        : (isMac ? createMacTrayImage(nativeImage, loaded) : loaded);
    } else {
      iconPath = resolveDesktopIconPath({ preferIco: false });
      const pngImage = nativeImage.createFromPath(iconPath);
      trayIcon = !pngImage.isEmpty()
        ? (isMac ? createMacTrayImage(nativeImage, pngImage) : pngImage)
        : nativeImage.createEmpty();
    }
  } catch {
    trayIcon = nativeImage.createEmpty();
  }
  tray = new Tray(trayIcon);
  const zh = app.getLocale().startsWith("zh");
  const contextMenu = Menu.buildFromTemplate([
    { label: zh ? "显示 NavoPath" : "Show NavoPath", click: () => showMainWindow() },
    { label: zh ? `语音指令 (${voiceHudService.getConfig().shortcut})` : `Voice command (${voiceHudService.getConfig().shortcut})`, click: () => voiceHudService.openForRecording() },
    {
      id: "low-memory-mode",
      label: zh ? "低内存模式（下次启动生效）" : "Low memory mode (applies on next launch)",
      type: "checkbox",
      visible: process.platform === "win32",
      checked: readLowMemoryMode(renderingPreferencesPath),
      click: (item) => {
        try {
          writeLowMemoryMode(renderingPreferencesPath, item.checked);
        } catch (error) {
          item.checked = readLowMemoryMode(renderingPreferencesPath);
          console.warn("Could not save low memory mode:", error);
          dialog.showErrorBox(
            zh ? "低内存模式" : "Low memory mode",
            zh ? "无法保存设置。请重试。" : "The preference could not be saved. Try again.",
          );
        }
      },
    },
    { type: "separator" },
    { label: zh ? "退出" : "Quit", click: () => { isQuitting = true; app.quit(); } }
  ]);
  tray.setToolTip(DESKTOP_PRODUCT_NAME);
  tray.setContextMenu(contextMenu);
  if (!isMac) tray.on("click", () => showMainWindow());
}

app.on("before-quit", () => { isQuitting = true; voiceHudService.dispose(); extensionHost.dispose(); for (const auth of aiSessions.values()) auth.dispose(); });

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    // Keep app alive in tray; only quit when user explicitly exits from tray
    if (!isQuitting) {
      const win = primaryWindowRegistry.get();
      if (win) win.hide();
    } else {
      app.quit();
    }
  }
});

const { createWeReadConnection } = require("./weread-connection.cjs");
const { createChatGptAuth, createSystemProxyFetch } = require("./chatgpt-auth.cjs");
const weReadConnection = createWeReadConnection({ directory: path.join(app.getPath("userData"), "connection-secrets"), safeStorage });
const aiSessions = new Map();
function accountAuth(id) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error("Invalid AI account");
  if (!aiSessions.has(id)) aiSessions.set(id, createChatGptAuth({
  directory: path.join(app.getPath("userData"), "connection-secrets", "ai-" + id),
  safeStorage,
  shell,
  fetchImpl: createSystemProxyFetch({ app, net }),
  onFocusWindow: () => showMainWindow(),
  }));
  return aiSessions.get(id);
}
const requirePrimary = (event, handler) => (
  isPrimaryWindowEvent(event) ? handler() : { ok: false, code: "forbidden", message: "Only the main window can manage ChatGPT sign-in." }
);
handleTrusted("chatgpt-auth:status", (event, account) => requirePrimary(event, () => accountAuth(account).getStatus()));
handleTrusted("chatgpt-auth:sign-in", (event, account) => requirePrimary(event, () => accountAuth(account).signIn()));
handleTrusted("chatgpt-auth:cancel", (event, account) => requirePrimary(event, () => accountAuth(account).cancelSignIn()));
handleTrusted("chatgpt-auth:sign-out", (event, account) => requirePrimary(event, () => accountAuth(account).signOut()));
handleTrusted("chatgpt-auth:get-access-token", (event, account, options) => requirePrimary(event, () => accountAuth(account).getAccessToken({ forceRefresh: Boolean(options?.forceRefresh) })));
handleTrusted("chatgpt-auth:list-models", (event, account) => requirePrimary(event, () => accountAuth(account).listModels()));
handleTrusted("reading:weread-v2", (_event, scope, command) => weReadConnection.runPlugin(scope, command));
handleTrusted("reading:weread", (_event, scope, action, candidate) => weReadConnection.run(scope, action, candidate));
handleTrusted("desktop-auth:take", (event) => isPrimaryWindowEvent(event) ? desktopAuthInbox.take() : null);
handleTrusted("auth-storage:get", (_event, key) => readAuthStorage(key));
handleTrusted("auth-storage:set", (_event, key, value) => writeAuthStorage(key, value));
handleTrusted("auth-storage:remove", (_event, key) => removeAuthStorage(key));
handleTrusted("extensions:fetch", (_event, url) => extensionHost.fetch(url));
handleTrusted("extensions:read-official-package", (_event, id) => readOfficialPackage(extensionAssetDirectory, id));
handleTrusted("extensions:start", (event, key, hash, files, entry) => extensionHost.start(event.sender, key, hash, files, entry));
handleTrusted("extensions:invoke", (event, key, method, payload) => extensionHost.invoke(event.sender, key, method, payload));
handleTrusted("extensions:stop", (event, key) => extensionHost.stop(event.sender, key));
handleTrusted("extensions:open-directory", () => extensionHost.openDirectory());
handleTrusted("updater:takePostUpdateNotice", (event) => {
  const win = windowFromEvent(BrowserWindow, event);
  if (!app.isPackaged || !win?.isVisible() || !(isPrimaryWindowEvent(event) || compactWindowService?.ownsWindow(win))) return null;
  const { currentVersion: version, currentHighlights: highlights } = desktopUpdater.getState();
  return takePostUpdateNotice({
    version, highlights,
    profileFile: path.join(app.getPath("userData"), "post-update-version"),
    installerFile: path.join(process.resourcesPath, "navopath-upgraded-from"),
  });
});
handleTrusted("updater:getState", () => desktopUpdater.getState());
handleTrusted("updater:getAutomaticUpdateChecks", () => desktopUpdater.getAutomaticUpdateChecks());
handleTrusted("updater:setAutomaticUpdateChecks", (_event, enabled) => desktopUpdater.setAutomaticUpdateChecks(enabled));
handleTrusted("updater:getAcceptBetaUpdates", () => desktopUpdater.getAcceptBetaUpdates());
handleTrusted("updater:setAcceptBetaUpdates", (_event, enabled) => desktopUpdater.setAcceptBetaUpdates(enabled));
handleTrusted("updater:check", () => desktopUpdater.check(true));
handleTrusted("updater:install", () => desktopUpdater.install());

// Auto-launch at system startup (toggled from Settings)
handleTrusted("autolaunch:get", () => {
  try {
    return app.getLoginItemSettings().openAtLogin;
  } catch {
    return false;
  }
});
handleTrusted("autolaunch:set", (_event, enabled) => {
  try {
    app.setLoginItemSettings({ openAtLogin: !!enabled });
    return app.getLoginItemSettings().openAtLogin;
  } catch {
    return false;
  }
});

// Local JSON recovery snapshots, batched by the primary renderer.
handleTrusted("backup:writeSnapshot", (event, payload) => {
  if (!isPrimaryWindowEvent(event)) return { ok: false, error: "Only the main window can write recovery snapshots." };
  try {
    const { dir } = getPaths();
    return writeManagedSnapshots(dir, payload, app.getVersion());
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

handleTrusted("backup:readLatest", (event, accountId) => {
  if (!isPrimaryWindowEvent(event)) return { ok: false, error: "Only the main window can read recovery snapshots." };
  try {
    const { dir } = getPaths();
    if (accountId !== undefined && (typeof accountId !== "string"
      || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(accountId))) return { ok: false, error: "Invalid account ID." };
    const payload = readLatestManagedSnapshot(dir, accountId);
    return payload ? { ok: true, payload } : { ok: false, reason: "not-found" };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

handleTrusted("backup:listSnapshots", (event) => {
  if (!isPrimaryWindowEvent(event)) return { ok: false, error: "Only the main window can list recovery snapshots." };
  try {
    const { dir } = getPaths();
    return { ok: true, directory: dir, snapshots: listSnapshotEntries(dir) };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

handleTrusted("backup:readSnapshot", (event, fileName) => {
  if (!isPrimaryWindowEvent(event)) return { ok: false, error: "Only the main window can read recovery snapshots." };
  if (!isSafeSnapshotFileName(fileName)) return { ok: false, error: "Invalid snapshot filename." };
  try {
    const { dir } = getPaths();
    const targetPath = path.join(dir, fileName);
    if (!fs.existsSync(targetPath)) return { ok: false, reason: "not-found" };
    return { ok: true, payload: readSnapshotFile(targetPath) };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

handleTrusted("backup:openDirectory", async (event) => {
  if (!isPrimaryWindowEvent(event)) return { ok: false, error: "Only the main window can open the backup folder." };
  try {
    const { dir } = getPaths();
    fs.mkdirSync(dir, { recursive: true });
    const openError = await shell.openPath(dir);
    if (openError) return { ok: false, error: openError };
    return { ok: true, directory: dir };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

// ============================================================
// Desktop widget window (always-on-top mini panel)
// ============================================================
const widgetIconPath = resolveDesktopIconPath();
let compactWindowService = null;
function isApplicationWindowEvent(event) {
  const win = windowFromEvent(BrowserWindow, event);
  return Boolean(
    win
    && (win === primaryWindowRegistry.get() || compactWindowService?.ownsWindow(win)),
  );
}
const widgetWindowService = createWidgetWindowService({
  BrowserWindow,
  app,
  ipcMain: trustedIpcMain,
  screen,
  fs,
  path,
  env: process.env,
  platform: process.platform,
  preloadPath: path.join(__dirname, "preload.cjs"),
  localIndexPath,
  iconPath: widgetIconPath,
  setTaskbarBrand,
  rendererPolicy,
  openExternal: (url) => shell.openExternal(url),
});
widgetWindowService.registerIpc();

function refreshWindowBackgrounds() {
  const color = getBackgroundColor();
  const dark = nativeTheme.shouldUseDarkColors;
  voiceHudService?.setTheme({ dark, lang: app.getLocale().startsWith("zh") ? "zh" : "en" });
  for (const win of [primaryWindowRegistry.get(), compactWindowService?.getWindow()]) {
    if (win && !win.isDestroyed()) {
      win.setBackgroundColor(color);
      if (process.platform === "win32") {
        win.setTitleBarOverlay?.(resolveTitleBarOverlayOptions(
          dark,
          dockWindowService.isDocked(win)
            ? DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT
            : DESKTOP_TITLEBAR_OVERLAY_HEIGHT,
        ));
      }
    }
  }
}

nativeTheme.on("updated", refreshWindowBackgrounds);
handleTrusted("theme:get", getThemeState);
handleTrusted("theme:set-source", (_event, source) => {
  if (normalizeThemeSource(source) !== source) throw new TypeError("Invalid theme source");
  nativeTheme.themeSource = source;
  refreshWindowBackgrounds();
  try {
    writeThemeSource(themePreferencesPath, source);
  } catch (error) {
    console.warn("Could not persist desktop theme preference", error);
  }
  return getThemeState();
});

compactWindowService = createCompactWindowService({
  getBackgroundColor,
  getTitleBarOverlay: (docked) => resolveTitleBarOverlayOptions(
    nativeTheme.shouldUseDarkColors,
    docked ? DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT : DESKTOP_TITLEBAR_OVERLAY_HEIGHT,
  ),
  BrowserWindow,
  app,
  ipcMain: trustedIpcMain,
  screen,
  fs,
  env: process.env,
  platform: process.platform,
  preloadPath: path.join(__dirname, "preload.cjs"),
  localIndexPath,
  iconPath: widgetIconPath,
  windowIcon: resolveWindowIconImage() || widgetIconPath,
  applyWindowIcon,
  setTaskbarBrand,
  rendererPolicy,
  openExternal: (url) => shell.openExternal(url),
  canControl: isApplicationWindowEvent,
  restoreDock: (win) => dockWindowService.restore(win, "compact"),
  showDock: (win) => dockWindowService.show(win),
});
compactWindowService.registerIpc();

const dockWindowService = createDockWindowService({
  ipcMain: trustedIpcMain,
  handleIpcMain: ipcMain,
  platform: process.platform,
  getTitleBarOverlay: (docked) => resolveTitleBarOverlayOptions(
    nativeTheme.shouldUseDarkColors,
    docked ? DESKTOP_COMPACT_TITLEBAR_OVERLAY_HEIGHT : DESKTOP_TITLEBAR_OVERLAY_HEIGHT,
  ),
  createHandle: (side) => {
    const handle = new BrowserWindow({
      width: 24, height: 64, show: false, frame: false, transparent: true,
      hasShadow: false, resizable: false, movable: false, minimizable: false,
      maximizable: false, skipTaskbar: true, alwaysOnTop: true,
      ...(process.platform === "win32" ? { thickFrame: false } : {}),
      webPreferences: {
        preload: path.join(__dirname, "dock-handle-preload.cjs"),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      },
    });
    if (isMac) {
      handle.setAlwaysOnTop(true, "floating");
      handle.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
    }
    handle.on("close", (event) => {
      if (!isQuitting) event.preventDefault();
    });
    handle.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    handle.webContents.on("will-navigate", (event) => event.preventDefault());
    void handle.loadFile(path.join(__dirname, "dock-handle.html"), { query: { side } });
    return handle;
  },
  readPreferences: () => {
    try { return JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "dock-preferences.json"), "utf8")); }
    catch { return {}; }
  },
  writePreferences: (preferences) => {
    const target = path.join(app.getPath("userData"), "dock-preferences.json");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(`${target}.tmp`, JSON.stringify(preferences), "utf8");
    fs.renameSync(`${target}.tmp`, target);
  },
  screen,
  getWindow: (event) => windowFromEvent(BrowserWindow, event),
  canControl: isApplicationWindowEvent,
  isQuitting: () => isQuitting,
});
dockWindowService.registerIpc();

const voiceHudPreferencesPath = path.join(app.getPath("userData"), "voice-hud-preferences.json");
const voiceHudService = createVoiceHudService({
  BrowserWindow,
  globalShortcut,
  ipcMain,
  screen,
  assertTrustedSender: rendererPolicy.assertTrustedSender,
  getPrimaryWindow: () => primaryWindowRegistry.get(),
  showMainWindow: () => showMainWindow(),
  isDark: () => nativeTheme.shouldUseDarkColors,
  getLang: () => (app.getLocale().startsWith("zh") ? "zh" : "en"),
  readPreferences: () => {
    try { return JSON.parse(fs.readFileSync(voiceHudPreferencesPath, "utf8")); }
    catch { return {}; }
  },
  writePreferences: (preferences) => {
    fs.mkdirSync(path.dirname(voiceHudPreferencesPath), { recursive: true });
    fs.writeFileSync(`${voiceHudPreferencesPath}.tmp`, JSON.stringify(preferences), "utf8");
    fs.renameSync(`${voiceHudPreferencesPath}.tmp`, voiceHudPreferencesPath);
  },
});
voiceHudService.registerIpc();

app.whenReady().then(() => {
  const defaultSession = session.defaultSession;
  if (!defaultSession) return;
  const allowMedia = (url) => rendererPolicy.isTrustedUrl(url) || voiceHudService.isHudUrl(url);
  defaultSession.setPermissionCheckHandler?.((webContents, permission, requestingOrigin) => {
    if (permission === "media") return allowMedia(requestingOrigin || webContents?.getURL?.() || "");
    return true;
  });
  defaultSession.setPermissionRequestHandler?.((webContents, permission, callback, details) => {
    if (permission === "media") {
      callback(allowMedia(details?.requestingUrl || webContents?.getURL?.() || ""));
      return;
    }
    callback(true);
  });
});

const widgetIpcPolicy = createWidgetIpcPolicy({
  BrowserWindow,
  widgetWindowService,
  getPrimaryWindow: () => primaryWindowRegistry.get(),
});

// A timer-only window can be shorter than one menu row. Use a native popup
// outside its bounds, then route the choice through the existing widget policy.
handleTrusted("widget:context-menu", (event, options) => {
  const win = widgetWindowService.getWindow();
  if (!win || win.isDestroyed() || win.webContents !== event.sender || !widgetIpcPolicy.canSendAction(event)) return null;
  return new Promise(resolve => {
    const template = require("./widget-context-menu.cjs").widgetContextMenu(options, resolve, showMainWindow);
    Menu.buildFromTemplate(template).popup({ window: win, callback: () => resolve(null) });
  });
});

// Relay: widget renderer → main window (action requests)
onTrusted("widget:action", (event, action) => {
  if (!widgetIpcPolicy.canSendAction(event)) return;
  const safeAction = sanitizeWidgetAction(action);
  if (!safeAction) return;
  const main = primaryWindowRegistry.get();
  if (main) broadcastToLiveWindows([main], "widget:action", safeAction);
});

// Relay: main window → widget renderer (snapshot pushes)
onTrusted("widget:push-snapshot", (event, snapshot) => {
  if (!widgetIpcPolicy.canPushSnapshot(event)) return;
  widgetWindowService.broadcastSnapshot(snapshot);
});
