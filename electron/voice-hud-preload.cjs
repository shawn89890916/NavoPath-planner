const { contextBridge, ipcRenderer } = require("electron");

const listen = (channel, handler) => {
  const wrapped = (_event, payload) => handler(payload);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
};

contextBridge.exposeInMainWorld("voiceHudApi", {
  onStart: (handler) => listen("voice-hud:start", handler),
  onMode: (handler) => listen("voice-hud:mode", handler),
  onStopAndSubmit: (handler) => listen("voice-hud:stop-and-submit", handler),
  onStatus: (handler) => listen("voice-hud:status", handler),
  onTheme: (handler) => listen("voice-hud:theme", handler),
  submitAudio: (payload) => ipcRenderer.send("voice-hud:submit-audio", payload),
  submitText: (payload) => ipcRenderer.send("voice-hud:submit-text", payload),
  sendAction: (payload) => ipcRenderer.send("voice-hud:action", payload),
  setInteractive: (interactive) => ipcRenderer.send("voice-hud:set-interactive", Boolean(interactive)),
  setFocusable: (focusable) => ipcRenderer.send("voice-hud:set-focusable", Boolean(focusable)),
  setPhase: (phase) => ipcRenderer.send("voice-hud:set-phase", String(phase || "")),
  resize: (size) => ipcRenderer.send("voice-hud:resize", size),
  hide: () => ipcRenderer.send("voice-hud:hide"),
});
