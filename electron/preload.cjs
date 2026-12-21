const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopApi", {
  authStorage: {
    getItem: (key) => ipcRenderer.invoke("auth-storage:get", key),
    setItem: (key, value) => ipcRenderer.invoke("auth-storage:set", key, value),
    removeItem: (key) => ipcRenderer.invoke("auth-storage:remove", key)
  },
  chatgptAuth: {
    getStatus: () => ipcRenderer.invoke("chatgpt-auth:status"),
    signIn: () => ipcRenderer.invoke("chatgpt-auth:sign-in"),
    cancelSignIn: () => ipcRenderer.invoke("chatgpt-auth:cancel"),
    signOut: () => ipcRenderer.invoke("chatgpt-auth:sign-out"),
    getAccessToken: () => ipcRenderer.invoke("chatgpt-auth:access-token"),
    refreshModels: () => ipcRenderer.invoke("chatgpt-auth:refresh-models"),
  },
  getUpdateState: () => ipcRenderer.invoke("updater:getState"),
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
    start: (key, hash, files, entry) => ipcRenderer.invoke("extensions:start", key, hash, files, entry),
    invoke: (key, method, payload) => ipcRenderer.invoke("extensions:invoke", key, method, payload),
    stop: (key) => ipcRenderer.invoke("extensions:stop", key),
    openDirectory: () => ipcRenderer.invoke("extensions:open-directory"),
  },
  writeSnapshot: (payload) => ipcRenderer.invoke("backup:writeSnapshot", payload),
  readLatestSnapshot: () => ipcRenderer.invoke("backup:readLatest"),
  dockWindow: {
    getSide: () => ipcRenderer.invoke("dock-window:get-side"),
    setSide: (side) => ipcRenderer.invoke("dock-window:set-side", side),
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
  isDesktop: () => true
});
