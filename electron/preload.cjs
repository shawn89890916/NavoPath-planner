const { contextBridge, ipcRenderer } = require("electron");

let aiAccount = "";
contextBridge.exposeInMainWorld("desktopApi", {
  readingWeReadV2: (scope, command) => ipcRenderer.invoke("reading:weread-v2", scope, command),
  readingWeRead: (scope, action, candidate) => ipcRenderer.invoke("reading:weread", scope, action, candidate),
  chatgptAuth: {
    selectAccount: (id) => { aiAccount = id; },
    getStatus: () => ipcRenderer.invoke("chatgpt-auth:status", aiAccount),
    signIn: () => ipcRenderer.invoke("chatgpt-auth:sign-in", aiAccount),
    cancelSignIn: () => ipcRenderer.invoke("chatgpt-auth:cancel", aiAccount),
    signOut: () => ipcRenderer.invoke("chatgpt-auth:sign-out", aiAccount),
    getAccessToken: (options) => ipcRenderer.invoke("chatgpt-auth:get-access-token", aiAccount, options),
    listModels: () => ipcRenderer.invoke("chatgpt-auth:list-models", aiAccount),
  },
  authStorage: {
    getItem: (key) => ipcRenderer.invoke("auth-storage:get", key),
    setItem: (key, value) => ipcRenderer.invoke("auth-storage:set", key, value),
    removeItem: (key) => ipcRenderer.invoke("auth-storage:remove", key)
  },
  takeDesktopAuthCode: () => ipcRenderer.invoke("desktop-auth:take"),
  onDesktopAuthReady: (listener) => {
    const handler = () => listener();
    ipcRenderer.on("desktop-auth:ready", handler);
    return () => ipcRenderer.removeListener("desktop-auth:ready", handler);
  },
  takePostUpdateNotice: () => ipcRenderer.invoke("updater:takePostUpdateNotice"),
  getThemeState: () => ipcRenderer.invoke("theme:get"),
  setThemeSource: (source) => ipcRenderer.invoke("theme:set-source", source),
  getUpdateState: () => ipcRenderer.invoke("updater:getState"),
  getAutomaticUpdateChecks: () => ipcRenderer.invoke("updater:getAutomaticUpdateChecks"),
  setAutomaticUpdateChecks: (enabled) => ipcRenderer.invoke("updater:setAutomaticUpdateChecks", enabled),
  getAcceptBetaUpdates: () => ipcRenderer.invoke("updater:getAcceptBetaUpdates"),
  setAcceptBetaUpdates: (enabled) => ipcRenderer.invoke("updater:setAcceptBetaUpdates", enabled),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  onUpdateState: (listener) => {
    const handler = (_event, state) => listener(state);
    ipcRenderer.on("updater:state", handler);
    return () => ipcRenderer.removeListener("updater:state", handler);
  },
  getAutoLaunch: () => ipcRenderer.invoke("autolaunch:get"),
  setAutoLaunch: (enabled) => ipcRenderer.invoke("autolaunch:set", enabled),
  extensions: {
    fetch: (url) => ipcRenderer.invoke("extensions:fetch", url),
    readOfficialPackage: (id) => ipcRenderer.invoke("extensions:read-official-package", id),
    start: (key, hash, files, entry) => ipcRenderer.invoke("extensions:start", key, hash, files, entry),
    invoke: (key, method, payload) => ipcRenderer.invoke("extensions:invoke", key, method, payload),
    stop: (key) => ipcRenderer.invoke("extensions:stop", key),
    openDirectory: () => ipcRenderer.invoke("extensions:open-directory"),
  },
  writeSnapshot: (payload) => ipcRenderer.invoke("backup:writeSnapshot", payload),
  readLatestSnapshot: (accountId) => ipcRenderer.invoke("backup:readLatest", accountId),
  listSnapshots: () => ipcRenderer.invoke("backup:listSnapshots"),
  readSnapshot: (fileName) => ipcRenderer.invoke("backup:readSnapshot", fileName),
  openBackupDirectory: () => ipcRenderer.invoke("backup:openDirectory"),
  dockWindow: {
    getSide: () => ipcRenderer.invoke("dock-window:get-side"),
    setSide: (side) => ipcRenderer.invoke("dock-window:set-side", side),
    undock: () => ipcRenderer.invoke("dock-window:undock"),
    getPreferences: () => ipcRenderer.invoke("dock-window:get-preferences"),
    setPreferences: (patch) => ipcRenderer.invoke("dock-window:set-preferences", patch),
  },
  compactWindow: {
    open: (options) => ipcRenderer.invoke("compact-window:open", options),
    close: () => ipcRenderer.invoke("compact-window:close"),
    setAlwaysOnTop: (enabled) => ipcRenderer.invoke("compact-window:set-always-on-top", Boolean(enabled)),
  },
  widget: {
    open: () => ipcRenderer.invoke("widget:open"),
    close: () => ipcRenderer.invoke("widget:close"),
    contextMenu: (options) => ipcRenderer.invoke("widget:context-menu", options),
    togglePopover: () => ipcRenderer.invoke("widget:toggle-popover"),
    closePopover: () => ipcRenderer.invoke("widget:close-popover"),
    setAlwaysOnTop: (enabled) => ipcRenderer.invoke("widget:set-always-on-top", Boolean(enabled)),
    getBounds: () => ipcRenderer.invoke("widget:get-bounds"),
    setBounds: (bounds) => ipcRenderer.invoke("widget:set-bounds", bounds),
    getWorkArea: () => ipcRenderer.invoke("widget:get-work-area"),
    sendAction: (action) => ipcRenderer.send("widget:action", action),
    onSnapshot: (listener) => {
      const handler = (_event, snapshot) => listener(snapshot);
      ipcRenderer.on("widget:snapshot", handler);
      return () => ipcRenderer.removeListener("widget:snapshot", handler);
    },
    onPopoverState: (listener) => {
      const handler = (_event, open) => listener(Boolean(open));
      ipcRenderer.on("widget:popover-state", handler);
      return () => ipcRenderer.removeListener("widget:popover-state", handler);
    },
    onAction: (listener) => {
      const handler = (_event, action) => listener(action);
      ipcRenderer.on("widget:action", handler);
      return () => ipcRenderer.removeListener("widget:action", handler);
    },
    pushSnapshot: (snapshot) => ipcRenderer.send("widget:push-snapshot", snapshot),
  },
  voiceHud: {
    getConfig: () => ipcRenderer.invoke("voice-hud:get-config"),
    setConfig: (patch) => ipcRenderer.invoke("voice-hud:set-config", patch),
    syncTheme: (theme) => ipcRenderer.send("voice-hud:sync-theme", theme),
    sendStatus: (payload) => ipcRenderer.send("voice-hud:status", payload),
    onAudioCommand: (listener) => {
      const handler = (_event, payload) => listener(payload);
      ipcRenderer.on("voice-hud:audio-command", handler);
      return () => ipcRenderer.removeListener("voice-hud:audio-command", handler);
    },
    onTextCommand: (listener) => {
      const handler = (_event, payload) => listener(payload);
      ipcRenderer.on("voice-hud:text-command", handler);
      return () => ipcRenderer.removeListener("voice-hud:text-command", handler);
    },
    onAction: (listener) => {
      const handler = (_event, payload) => listener(payload);
      ipcRenderer.on("voice-hud:action", handler);
      return () => ipcRenderer.removeListener("voice-hud:action", handler);
    },
    onState: (listener) => {
      const handler = (_event, payload) => listener(payload);
      ipcRenderer.on("voice-hud:state", handler);
      return () => ipcRenderer.removeListener("voice-hud:state", handler);
    },
  },
  onWorkspaceIdle: (listener) => {
    const handler = (_event, idle) => listener(Boolean(idle));
    ipcRenderer.on("workspace:idle", handler);
    return () => ipcRenderer.removeListener("workspace:idle", handler);
  },
  desktopChrome: process.platform === "win32" ? "win" : process.platform === "darwin" ? "mac" : "none",
  isDesktop: () => true
});
