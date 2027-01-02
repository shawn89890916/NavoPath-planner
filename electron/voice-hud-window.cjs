const { spawn } = require("node:child_process");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const DEFAULT_VOICE_SHORTCUT = "Alt+N";
const HOLD_THRESHOLD_MS = 260;
const HUD_WIDTH = 620;
const HUD_HEIGHT = 580;
const HUD_BOTTOM_MARGIN = 12;

const VK_MAP = {
  alt: 0x12,
  option: 0x12,
  ctrl: 0x11,
  control: 0x11,
  cmdorctrl: process.platform === "darwin" ? 0x5b : 0x11,
  shift: 0x10,
  space: 0x20,
  meta: 0x5b,
  super: 0x5b,
  command: 0x5b,
};

function normalizeShortcut(value) {
  if (typeof value !== "string") return DEFAULT_VOICE_SHORTCUT;
  const cleaned = value
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1).toLowerCase()))
    .join("+");
  if (!cleaned || !/\+/.test(cleaned)) return DEFAULT_VOICE_SHORTCUT;
  return cleaned;
}

function acceleratorToVirtualKeys(accelerator) {
  const parts = normalizeShortcut(accelerator).split("+");
  const vks = [];
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(VK_MAP, lower)) {
      vks.push(VK_MAP[lower]);
      continue;
    }
    if (/^[A-Z0-9]$/.test(part)) {
      vks.push(part.charCodeAt(0));
      continue;
    }
    const fMatch = /^F([1-9]|1[0-2])$/i.exec(part);
    if (fMatch) {
      vks.push(0x6f + Number(fMatch[1]));
      continue;
    }
    return [];
  }
  return Array.from(new Set(vks));
}

function createHoldWatcher({ platform, spawnImpl = spawn, onRelease, onUnavailable }) {
  if (platform !== "win32") {
    return { watch: () => {}, cancel: () => {}, warmup: () => {}, dispose: () => {} };
  }
  let child = null;
  let watching = false;
  let activeWatchId = 0;
  let nextWatchId = 1;
  let buffer = "";

  const notifyUnavailable = () => {
    if (!watching) return;
    watching = false;
    activeWatchId = 0;
    if (typeof onUnavailable === "function") onUnavailable();
    else onRelease?.();
  };

  const ensureProcess = () => {
    if (child && !child.killed) return child;
    const script = [
      "$ErrorActionPreference = 'Stop'",
      "$ab = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object Reflection.AssemblyName('NavoKeys')), [Reflection.Emit.AssemblyBuilderAccess]::Run)",
      "$mb = $ab.DefineDynamicModule('NavoKeys')",
      "$tb = $mb.DefineType('Keys', [Reflection.TypeAttributes]'Public, Abstract, Sealed, BeforeFieldInit')",
      "function Add-PInvoke($name, $dll, $ret, $argsType) {",
      "  $mi = $tb.DefinePInvokeMethod($name, $dll, [Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [Reflection.CallingConventions]::Standard, $ret, [Type[]]$argsType, [Runtime.InteropServices.CallingConvention]::Winapi, [Runtime.InteropServices.CharSet]::Unicode)",
      "  $mi.SetImplementationFlags($mi.GetMethodImplementationFlags() -bor [Reflection.MethodImplAttributes]::PreserveSig)",
      "  return $mi",
      "}",
      "$null = Add-PInvoke 'GetAsyncKeyState' 'user32.dll' ([Int16]) @([Int32])",
      "$null = Add-PInvoke 'SetWindowsHookExW' 'user32.dll' ([IntPtr]) @([Int32], [IntPtr], [IntPtr], [UInt32])",
      "$null = Add-PInvoke 'UnhookWindowsHookEx' 'user32.dll' ([Boolean]) @([IntPtr])",
      "$callNext = Add-PInvoke 'CallNextHookEx' 'user32.dll' ([IntPtr]) @([IntPtr], [Int32], [IntPtr], [IntPtr])",
      "$null = Add-PInvoke 'PeekMessageW' 'user32.dll' ([Boolean]) @([IntPtr], [IntPtr], [UInt32], [UInt32], [UInt32])",
      "$null = Add-PInvoke 'TranslateMessage' 'user32.dll' ([Boolean]) @([IntPtr])",
      "$null = Add-PInvoke 'DispatchMessageW' 'user32.dll' ([IntPtr]) @([IntPtr])",
      "$null = Add-PInvoke 'GetModuleHandleW' 'kernel32.dll' ([IntPtr]) @([String])",
      "$fHook = $tb.DefineField('Hook', [IntPtr], [Reflection.FieldAttributes]'Public, Static')",
      "$fVk = $tb.DefineField('SuppressVk', [Int32], [Reflection.FieldAttributes]'Public, Static')",
      "$cb = $tb.DefineMethod('HookProc', [Reflection.MethodAttributes]'Public, Static', [IntPtr], [Type[]]@([Int32], [IntPtr], [IntPtr]))",
      "$il = $cb.GetILGenerator()",
      "$lblPass = $il.DefineLabel()",
      "$lblEat = $il.DefineLabel()",
      "$locMsg = $il.DeclareLocal([Int32])",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldarg_0)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldc_I4_0)",
      "$il.Emit([Reflection.Emit.OpCodes]::Blt_S, $lblPass)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldarga_S, [byte]1)",
      "$il.Emit([Reflection.Emit.OpCodes]::Call, [IntPtr].GetMethod('ToInt32', [Type[]]@()))",
      "$il.Emit([Reflection.Emit.OpCodes]::Stloc, $locMsg)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldloc, $locMsg)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldc_I4, 0x0100)",
      "$il.Emit([Reflection.Emit.OpCodes]::Beq_S, $lblEat)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldloc, $locMsg)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldc_I4, 0x0104)",
      "$il.Emit([Reflection.Emit.OpCodes]::Bne_Un_S, $lblPass)",
      "$il.MarkLabel($lblEat)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldarg_2)",
      "$il.Emit([Reflection.Emit.OpCodes]::Call, [Runtime.InteropServices.Marshal].GetMethod('ReadInt32', [Type[]]@([IntPtr])))",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldsfld, $fVk)",
      "$il.Emit([Reflection.Emit.OpCodes]::Bne_Un_S, $lblPass)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldc_I4_1)",
      "$il.Emit([Reflection.Emit.OpCodes]::Conv_I)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ret)",
      "$il.MarkLabel($lblPass)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldsfld, $fHook)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldarg_0)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldarg_1)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ldarg_2)",
      "$il.Emit([Reflection.Emit.OpCodes]::Call, $callNext)",
      "$il.Emit([Reflection.Emit.OpCodes]::Ret)",
      "$delTb = $mb.DefineType('HookDel', [Reflection.TypeAttributes]'Public, Sealed, AnsiClass, AutoClass', [MulticastDelegate])",
      "$delCtor = $delTb.DefineConstructor([Reflection.MethodAttributes]'Public, HideBySig, SpecialName, RTSpecialName', [Reflection.CallingConventions]::Standard, [Type[]]@([Object], [IntPtr]))",
      "$delCtor.SetImplementationFlags([Reflection.MethodImplAttributes]'Runtime, Managed')",
      "$delInv = $delTb.DefineMethod('Invoke', [Reflection.MethodAttributes]'Public, HideBySig, NewSlot, Virtual', [IntPtr], [Type[]]@([Int32], [IntPtr], [IntPtr]))",
      "$delInv.SetImplementationFlags([Reflection.MethodImplAttributes]'Runtime, Managed')",
      "$keysType = $tb.CreateType()",
      "$delType = $delTb.CreateType()",
      "$hookProcDel = [Delegate]::CreateDelegate($delType, $keysType.GetMethod('HookProc'))",
      "$hookProcPtr = [Runtime.InteropServices.Marshal]::GetFunctionPointerForDelegate($hookProcDel)",
      "$msgBuf = [Runtime.InteropServices.Marshal]::AllocHGlobal(64)",
      "$mods = @(0x10, 0x11, 0x12, 0x5B, 0x5C, 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5)",
      "$hMod = $keysType::GetModuleHandleW($null)",
      "function Stop-KeyHook {",
      "  $h = $keysType::Hook",
      "  if ($h -ne [IntPtr]::Zero) { [void]$keysType::UnhookWindowsHookEx($h); $keysType::Hook = [IntPtr]::Zero }",
      "  $keysType::SuppressVk = 0",
      "}",
      "function Pump-Msgs {",
      "  while ($keysType::PeekMessageW($msgBuf, [IntPtr]::Zero, 0, 0, 1)) { [void]$keysType::TranslateMessage($msgBuf); [void]$keysType::DispatchMessageW($msgBuf) }",
      "}",
      "try {",
      "  while ($null -ne ($line = [Console]::ReadLine())) {",
      "    if ($line -eq 'quit') { break }",
      "    if ($line.StartsWith('watch ')) {",
      "      $parts = $line.Substring(6).Trim().Split(' ', 2)",
      "      $id = $parts[0]",
      "      $vks = [int[]]($parts[1].Trim().Split(',') | ForEach-Object { [int]$_ })",
      "      $triggerVks = [int[]]($vks | Where-Object { $mods -notcontains $_ })",
      "      try {",
      "        if ($triggerVks.Length -gt 0) {",
      "          $keysType::SuppressVk = $triggerVks[0]",
      "          $keysType::Hook = $keysType::SetWindowsHookExW(13, $hookProcPtr, $hMod, 0)",
      "        }",
      "        $sw = [Diagnostics.Stopwatch]::StartNew()",
      "        while ($sw.ElapsedMilliseconds -lt 120000) {",
      "          Pump-Msgs",
      "          $allDown = $true",
      "          foreach ($vk in $vks) { if (($keysType::GetAsyncKeyState($vk) -band 0x8000) -eq 0) { $allDown = $false; break } }",
      "          if (-not $allDown) {",
      "            [Console]::WriteLine(\"up $id\"); [Console]::Out.Flush()",
      "            if ($triggerVks.Length -gt 0 -and $keysType::Hook -ne [IntPtr]::Zero) {",
      "              $drain = [Diagnostics.Stopwatch]::StartNew()",
      "              while ($drain.ElapsedMilliseconds -lt 600) {",
      "                Pump-Msgs",
      "                if (($keysType::GetAsyncKeyState($triggerVks[0]) -band 0x8000) -eq 0) { break }",
      "                Start-Sleep -Milliseconds 12",
      "              }",
      "            }",
      "            break",
      "          }",
      "          Start-Sleep -Milliseconds 12",
      "        }",
      "      } finally { Stop-KeyHook }",
      "    }",
      "  }",
      "} finally { Stop-KeyHook; [Runtime.InteropServices.Marshal]::FreeHGlobal($msgBuf) }",
    ].join("\n");
    try {
      child = spawnImpl("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      });
      child.stdout?.on("data", (chunk) => {
        buffer += String(chunk);
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!watching || !trimmed) continue;
          if (trimmed === "up") {
            watching = false;
            activeWatchId = 0;
            onRelease?.();
            continue;
          }
          const match = /^up\s+(\d+)$/.exec(trimmed);
          if (match && Number(match[1]) === activeWatchId) {
            watching = false;
            activeWatchId = 0;
            onRelease?.();
          }
        }
      });
      child.on("exit", () => {
        child = null;
        notifyUnavailable();
      });
      child.on("error", () => {
        child = null;
        notifyUnavailable();
      });
    } catch {
      child = null;
    }
    return child;
  };

  return {
    watch: (vks) => {
      if (!vks.length) return;
      const proc = ensureProcess();
      if (!proc?.stdin?.writable) {
        watching = true;
        notifyUnavailable();
        return;
      }
      const id = nextWatchId++;
      activeWatchId = id;
      watching = true;
      try {
        proc.stdin.write(`watch ${id} ${vks.join(",")}\n`);
      } catch {
        notifyUnavailable();
      }
    },
    cancel: () => {
      watching = false;
      activeWatchId = 0;
    },
    warmup: () => {
      ensureProcess();
    },
    dispose: () => {
      watching = false;
      activeWatchId = 0;
      if (!child) return;
      try { child.stdin?.write("quit\n"); } catch {}
      try { child.kill(); } catch {}
      child = null;
    },
  };
}

function createVoiceHudService(deps) {
  const platform = deps.platform ?? process.platform;
  const htmlPath = deps.htmlPath || path.join(__dirname, "voice-hud.html");
  const preloadPath = deps.preloadPath || path.join(__dirname, "voice-hud-preload.cjs");
  const hudUrl = pathToFileURL(htmlPath).toString().toLowerCase();
  const holdThresholdMs = deps.holdThresholdMs ?? HOLD_THRESHOLD_MS;
  const nowFn = deps.now ?? Date.now;

  let win = null;
  let ready = false;
  let pendingShow = null;
  let ipcRegistered = false;
  let registeredShortcut = null;
  let escapeShortcutRegistered = false;
  let theme = { dark: Boolean(deps.isDark?.()), lang: deps.getLang?.() || "zh", tokens: {}, contextLabel: "", safetyLevel: "approve" };
  let phase = "idle"; // idle | holding | holding-inline | locked | typing | processing | result
  let returnPhase = "idle";
  let pressedAt = 0;

  const isEscapeActivePhase = (p) => p === "holding" || p === "holding-inline" || p === "locked" || p === "processing";

  const unregisterEscapeShortcut = () => {
    if (!escapeShortcutRegistered) return;
    escapeShortcutRegistered = false;
    try { deps.globalShortcut.unregister("Escape"); } catch {}
  };

  const handleGlobalEscape = () => {
    if (!isEscapeActivePhase(phase)) {
      unregisterEscapeShortcut();
      return;
    }
    holdWatcher.cancel();
    sendToMain("voice-hud:action", { type: "cancel" });
    phase = "idle";
    syncEscapeShortcut();
    emitMainState();
    if (win && !win.isDestroyed()) {
      setWindowInteractive(false, false);
      if (ready) sendToHud("voice-hud:mode", { mode: "cancel-dismiss" });
      else win.hide();
    }
  };

  const syncEscapeShortcut = () => {
    if (isEscapeActivePhase(phase)) {
      if (!escapeShortcutRegistered) {
        try {
          escapeShortcutRegistered = Boolean(deps.globalShortcut.register("Escape", handleGlobalEscape));
        } catch {
          escapeShortcutRegistered = false;
        }
      }
    } else {
      unregisterEscapeShortcut();
    }
  };

  const readPrefs = () => {
    try {
      const parsed = deps.readPreferences?.() || {};
      return {
        enabled: parsed.enabled !== false,
        shortcut: normalizeShortcut(parsed.shortcut),
      };
    } catch {
      return { enabled: true, shortcut: DEFAULT_VOICE_SHORTCUT };
    }
  };
  let prefs = readPrefs();

  const sendToHud = (channel, payload) => {
    if (!win || win.isDestroyed()) return;
    if (!ready) return;
    win.webContents.send(channel, payload);
  };

  const sendToMain = (channel, payload) => {
    const mainWin = deps.getPrimaryWindow?.();
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send(channel, payload);
    }
  };

  let lastEmittedState = "";
  const emitMainState = () => {
    syncEscapeShortcut();
    const next = { active: phase !== "idle", phase };
    const key = `${next.active}:${next.phase}`;
    if (key === lastEmittedState) return;
    lastEmittedState = key;
    sendToMain("voice-hud:state", next);
  };

  const isHudSender = (event) => {
    if (win && !win.isDestroyed() && event?.sender && event.sender === win.webContents) return true;
    const senderUrl = (event?.senderFrame?.url || event?.sender?.getURL?.() || "").toLowerCase();
    return senderUrl === hudUrl || senderUrl.startsWith(`${hudUrl}?`);
  };

  const setWindowInteractive = (interactive, focusable) => {
    if (!win || win.isDestroyed()) return;
    if (interactive) win.setIgnoreMouseEvents?.(false);
    else win.setIgnoreMouseEvents?.(true, { forward: true });
    if (typeof focusable === "boolean") {
      win.setFocusable?.(focusable);
      if (focusable) win.focus?.();
    }
  };

  const handleRelease = () => {
    if (phase === "holding-inline") {
      const elapsed = nowFn() - pressedAt;
      const origin = returnPhase;
      returnPhase = "idle";
      if (elapsed < holdThresholdMs) {
        if (origin === "typing") {
          phase = "idle";
          emitMainState();
          if (win && !win.isDestroyed()) {
            setWindowInteractive(false, false);
            win.hide();
          }
          return;
        }
        phase = "result";
        emitMainState();
        setWindowInteractive(true, true);
        sendToHud("voice-hud:mode", { mode: "focus-followup" });
        return;
      }
      phase = "processing";
      emitMainState();
      sendToHud("voice-hud:stop-and-submit", {});
      return;
    }
    if (phase !== "holding") return;
    const elapsed = nowFn() - pressedAt;
    if (elapsed < holdThresholdMs) {
      phase = "typing";
      emitMainState();
      setWindowInteractive(true, true);
      if (!ready && pendingShow?.payload) {
        pendingShow.payload.mode = "fallback-text";
        return;
      }
      sendToHud("voice-hud:mode", { mode: "fallback-text" });
      return;
    }
    if (!ready) {
      pendingShow = null;
      phase = "idle";
      emitMainState();
      if (win && !win.isDestroyed()) {
        setWindowInteractive(false, false);
        win.hide();
      }
      return;
    }
    phase = "processing";
    emitMainState();
    sendToHud("voice-hud:stop-and-submit", {});
  };

  const handleWatcherUnavailable = () => {
    if (phase === "holding-inline") {
      handleRelease();
      return;
    }
    if (phase !== "holding") return;
    if (nowFn() - pressedAt >= holdThresholdMs) {
      handleRelease();
      return;
    }
    phase = "typing";
    emitMainState();
    if (!ready && pendingShow?.payload) {
      pendingShow.payload.mode = "fallback-text";
      return;
    }
    sendToHud("voice-hud:mode", { mode: "fallback-text" });
  };

  const holdWatcher = deps.createHoldWatcher
    ? deps.createHoldWatcher({ onRelease: handleRelease, onUnavailable: handleWatcherUnavailable })
    : createHoldWatcher({ platform, onRelease: handleRelease, onUnavailable: handleWatcherUnavailable });

  function positionOnActiveDisplay(target) {
    const point = deps.screen.getCursorScreenPoint?.() || { x: 0, y: 0 };
    const display = deps.screen.getDisplayNearestPoint?.(point) || deps.screen.getPrimaryDisplay();
    const area = display.workArea;
    const width = Math.min(HUD_WIDTH, Math.max(320, area.width - 24));
    const height = Math.min(HUD_HEIGHT, Math.max(240, area.height - 32));
    const x = Math.round(area.x + (area.width - width) / 2);
    const y = Math.round(area.y + area.height - height - HUD_BOTTOM_MARGIN);
    target.setBounds({ x, y, width, height });
  }

  function ensureWindow() {
    if (win && !win.isDestroyed()) return win;
    ready = false;
    win = new deps.BrowserWindow({
      width: HUD_WIDTH,
      height: HUD_HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
      backgroundColor: "#00000000",
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    if (platform === "darwin") win.setAlwaysOnTop(true, "screen-saver");
    else win.setAlwaysOnTop(true, "screen-saver");
    win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
    win.setIgnoreMouseEvents?.(true, { forward: true });
    win.webContents.on("did-finish-load", () => {
      ready = true;
      sendToHud("voice-hud:theme", theme);
      if (pendingShow) {
        const queued = pendingShow;
        pendingShow = null;
        sendToHud(queued.channel, queued.payload);
      }
    });
    win.on("closed", () => {
      win = null;
      ready = false;
      phase = "idle";
      emitMainState();
      pendingShow = null;
    });
    void win.loadFile(htmlPath);
    return win;
  }

  function startSession(source = "shortcut") {
    const target = ensureWindow();
    positionOnActiveDisplay(target);
    target.setFocusable?.(false);
    target.setIgnoreMouseEvents?.(true, { forward: true });
    if (typeof target.showInactive === "function") target.showInactive();
    else target.show();
    phase = platform === "win32" && source === "shortcut" ? "holding" : "typing";
    emitMainState();
    pressedAt = nowFn();
    const payload = {
      mode: phase === "holding" ? "holding" : "fallback-text",
      shortcut: prefs.shortcut,
      dark: theme.dark,
      lang: theme.lang,
      tokens: theme.tokens,
      contextLabel: theme.contextLabel,
      safetyLevel: theme.safetyLevel,
    };
    if (ready) sendToHud("voice-hud:start", payload);
    else pendingShow = { channel: "voice-hud:start", payload };

    if (phase === "holding") {
      holdWatcher.cancel();
      const vks = acceleratorToVirtualKeys(prefs.shortcut);
      holdWatcher.watch(vks);
    }
  }

  function handleShortcutPress() {
    if (phase === "holding" || phase === "holding-inline") return; // ignore OS key repeat while physically held
    if (phase === "locked") {
      phase = "processing";
      emitMainState();
      sendToHud("voice-hud:stop-and-submit", {});
      return;
    }
    if ((phase === "typing" || phase === "result") && win && !win.isDestroyed() && ready) {
      returnPhase = phase;
      phase = "holding-inline";
      emitMainState();
      pressedAt = nowFn();
      win.setFocusable?.(false);
      sendToHud("voice-hud:mode", { mode: "inline-holding" });
      if (platform === "win32") {
        holdWatcher.cancel();
        holdWatcher.watch(acceleratorToVirtualKeys(prefs.shortcut));
      }
      return;
    }
    if (phase === "typing") {
      holdWatcher.cancel();
      phase = "idle";
      emitMainState();
      if (win && !win.isDestroyed()) {
        win.setFocusable?.(false);
        win.setIgnoreMouseEvents?.(true, { forward: true });
        win.hide();
      }
      return;
    }
    startSession("shortcut");
  }

  function applyGlobalShortcut() {
    if (registeredShortcut) {
      try { deps.globalShortcut.unregister(registeredShortcut); } catch {}
      registeredShortcut = null;
    }
    if (!prefs.enabled) return { ok: true, registered: false, shortcut: prefs.shortcut };
    try {
      const ok = Boolean(deps.globalShortcut.register(prefs.shortcut, handleShortcutPress));
      if (ok) {
        registeredShortcut = prefs.shortcut;
        if (platform === "win32") holdWatcher.warmup?.();
      }
      return { ok, registered: ok, shortcut: prefs.shortcut, error: ok ? undefined : "SHORTCUT_IN_USE" };
    } catch {
      return { ok: false, registered: false, shortcut: prefs.shortcut, error: "INVALID_SHORTCUT" };
    }
  }

  function registerIpc() {
    if (ipcRegistered) return;
    ipcRegistered = true;

    deps.ipcMain.handle("voice-hud:get-config", (event) => {
      deps.assertTrustedSender?.(event);
      return { ...prefs, registered: Boolean(registeredShortcut) };
    });

    deps.ipcMain.handle("voice-hud:set-config", (event, next) => {
      deps.assertTrustedSender?.(event);
      const patch = next && typeof next === "object" ? next : {};
      prefs = {
        enabled: typeof patch.enabled === "boolean" ? patch.enabled : prefs.enabled,
        shortcut: typeof patch.shortcut === "string" ? normalizeShortcut(patch.shortcut) : prefs.shortcut,
      };
      try { deps.writePreferences?.(prefs); } catch {}
      const status = applyGlobalShortcut();
      return { ...prefs, ...status };
    });

    deps.ipcMain.on("voice-hud:status", (event, payload) => {
      try { deps.assertTrustedSender?.(event); } catch { return; }
      if (!payload || typeof payload !== "object") return;
      if (payload.phase === "fallback-text") {
        phase = "typing";
        emitMainState();
        setWindowInteractive(true, true);
      } else if (payload.phase === "done" || payload.phase === "undone" || payload.phase === "error" || payload.phase === "confirm" || payload.phase === "clarify") {
        phase = "result";
        emitMainState();
        setWindowInteractive(true, payload.phase === "confirm" || payload.phase === "clarify");
      } else if (payload.phase === "transcribing" || payload.phase === "thinking") {
        phase = "processing";
        emitMainState();
      }
      sendToHud("voice-hud:status", payload);
    });

    deps.ipcMain.on("voice-hud:submit-audio", (event, payload) => {
      if (!isHudSender(event) || !payload || typeof payload !== "object") return;
      phase = "processing";
      emitMainState();
      holdWatcher.cancel();
      sendToMain("voice-hud:audio-command", {
        audioBase64: typeof payload.audioBase64 === "string" ? payload.audioBase64 : "",
        mimeType: typeof payload.mimeType === "string" ? payload.mimeType : "audio/wav",
        durationMs: Number(payload.durationMs) || 0,
        conversationId: typeof payload.conversationId === "string" ? payload.conversationId.slice(0, 120) : undefined,
      });
    });

    deps.ipcMain.on("voice-hud:sync-theme", (event, payload) => {
      try { deps.assertTrustedSender?.(event); } catch { return; }
      if (!payload || typeof payload !== "object") return;
      const safeTokens = {};
      if (payload.tokens && typeof payload.tokens === "object") {
        for (const [k, v] of Object.entries(payload.tokens)) {
          if (/^--[a-z0-9-]+$/i.test(k) && typeof v === "string" && v.length < 240 && !/[;{}<>]/.test(v)) {
            safeTokens[k] = v;
          }
        }
      }
      theme = {
        dark: typeof payload.dark === "boolean" ? payload.dark : theme.dark,
        lang: payload.lang === "en" || payload.lang === "zh" ? payload.lang : theme.lang,
        tokens: Object.keys(safeTokens).length ? safeTokens : theme.tokens,
        contextLabel: typeof payload.contextLabel === "string" ? payload.contextLabel.slice(0, 80) : theme.contextLabel,
        safetyLevel: typeof payload.safetyLevel === "string" ? payload.safetyLevel.slice(0, 20) : theme.safetyLevel,
      };
      sendToHud("voice-hud:theme", theme);
    });

    deps.ipcMain.on("voice-hud:submit-text", (event, payload) => {
      if (!isHudSender(event) || !payload || typeof payload !== "object") return;
      const text = typeof payload.text === "string" ? payload.text.trim().slice(0, 4000) : "";
      if (!text) return;
      phase = "processing";
      emitMainState();
      sendToMain("voice-hud:text-command", {
        text,
        conversationId: typeof payload.conversationId === "string" ? payload.conversationId.slice(0, 120) : undefined,
      });
    });

    deps.ipcMain.on("voice-hud:action", (event, payload) => {
      if (!isHudSender(event) || !payload || typeof payload !== "object") return;
      if (payload.type === "cancel") {
        holdWatcher.cancel();
        if (isEscapeActivePhase(phase)) {
          phase = "idle";
          emitMainState();
        }
      }
      if (payload.type === "open-app" || payload.type === "focus-entity" || payload.type === "open-settings") {
        deps.showMainWindow?.();
      }
      sendToMain("voice-hud:action", payload);
    });

    deps.ipcMain.on("voice-hud:set-interactive", (event, interactive) => {
      if (!isHudSender(event) || !win || win.isDestroyed()) return;
      setWindowInteractive(Boolean(interactive));
    });

    deps.ipcMain.on("voice-hud:set-phase", (event, nextPhase) => {
      if (!isHudSender(event)) return;
      if (nextPhase === "holding-inline" || nextPhase === "locked" || nextPhase === "result" || nextPhase === "typing" || nextPhase === "processing" || nextPhase === "idle") {
        phase = nextPhase;
        emitMainState();
      }
    });

    deps.ipcMain.on("voice-hud:resize", (event, size) => {
      if (!isHudSender(event) || !win || win.isDestroyed() || !size || typeof size !== "object") return;
      const point = deps.screen.getCursorScreenPoint?.() || { x: 0, y: 0 };
      const display = deps.screen.getDisplayNearestPoint?.(point) || deps.screen.getPrimaryDisplay();
      const area = display.workArea;
      const rawW = Number(size.width) || HUD_WIDTH;
      const rawH = Number(size.height) || HUD_HEIGHT;
      const width = Math.min(Math.max(200, Math.round(rawW)), Math.min(720, Math.max(320, area.width - 24)));
      const height = Math.min(Math.max(56, Math.round(rawH)), Math.min(680, Math.max(200, area.height - 24)));
      const x = Math.round(area.x + (area.width - width) / 2);
      const y = Math.round(area.y + area.height - height - HUD_BOTTOM_MARGIN);
      win.setBounds({ x, y, width, height });
    });

    deps.ipcMain.on("voice-hud:set-focusable", (event, focusable) => {
      if (!isHudSender(event) || !win || win.isDestroyed()) return;
      win.setFocusable?.(Boolean(focusable));
      if (focusable) win.focus?.();
    });

    deps.ipcMain.on("voice-hud:hide", (event) => {
      if (!isHudSender(event)) return;
      holdWatcher.cancel();
      phase = "idle";
      emitMainState();
      if (win && !win.isDestroyed()) {
        setWindowInteractive(false, false);
        win.hide();
      }
    });
  }

  return {
    registerIpc,
    initShortcut: () => applyGlobalShortcut(),
    openForRecording: () => startSession("manual"),
    getConfig: () => ({ ...prefs, registered: Boolean(registeredShortcut) }),
    getPhase: () => phase,
    isHudUrl: (url) => {
      const lower = String(url || "").toLowerCase();
      return lower === hudUrl || lower.startsWith(`${hudUrl}?`);
    },
    setTheme: (nextTheme) => {
      theme = {
        ...theme,
        dark: typeof nextTheme?.dark === "boolean" ? nextTheme.dark : theme.dark,
        lang: nextTheme?.lang === "en" || nextTheme?.lang === "zh" ? nextTheme.lang : theme.lang,
      };
      sendToHud("voice-hud:theme", theme);
    },
    triggerShortcutForTest: () => handleShortcutPress(),
    releaseForTest: () => handleRelease(),
    dispose: () => {
      holdWatcher.dispose();
      unregisterEscapeShortcut();
      if (registeredShortcut) {
        try { deps.globalShortcut.unregister(registeredShortcut); } catch {}
        registeredShortcut = null;
      }
      if (win && !win.isDestroyed()) win.close();
      win = null;
      phase = "idle";
    },
  };
}

module.exports = {
  DEFAULT_VOICE_SHORTCUT,
  HOLD_THRESHOLD_MS,
  acceleratorToVirtualKeys,
  createHoldWatcher,
  createVoiceHudService,
  normalizeShortcut,
};
