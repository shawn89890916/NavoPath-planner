import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Language } from "../types";
import {
  recordBlobToWavBase64,
  runVoiceAudioToCommand,
  runVoiceHudAction,
  runVoiceTextCommand,
  type VoiceHudHost,
  type VoiceHudStatusPayload,
} from "../voiceHudBridge";
import "./VoiceQuickHud.css";

const HOLD_THRESHOLD_MS = 260;

type HudVisualState = "holding" | "locked" | "transcribing" | "thinking" | "done" | "confirm" | "clarify" | "undone" | "fallback-text" | "error";

export function matchVoiceShortcut(event: KeyboardEvent, shortcut = "Alt+N"): boolean {
  const parts = shortcut.split("+").map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (!parts.length) return false;
  const needAlt = parts.includes("alt") || parts.includes("option");
  const needCtrl = parts.includes("ctrl") || parts.includes("control");
  const needShift = parts.includes("shift");
  const needMeta = parts.includes("meta") || parts.includes("cmd") || parts.includes("command") || parts.includes("super");
  const keyToken = parts.find((part) => !["alt", "option", "ctrl", "control", "shift", "meta", "cmd", "command", "super"].includes(part));
  if (!keyToken) return false;
  if (event.altKey !== needAlt || event.ctrlKey !== needCtrl || event.shiftKey !== needShift || event.metaKey !== needMeta) return false;
  const codeMatch = keyToken.length === 1 && event.code === `Key${keyToken.toUpperCase()}`;
  const keyMatch = event.key.toLowerCase() === keyToken;
  return codeMatch || keyMatch;
}

export default function VoiceQuickHud({
  open,
  lang,
  dark,
  shortcut = "Alt+N",
  host,
  onClose,
}: {
  open: boolean;
  lang: Language;
  dark: boolean;
  shortcut?: string;
  host: VoiceHudHost;
  onClose: () => void;
}) {
  const zh = lang === "zh";
  const [state, setState] = useState<HudVisualState>("holding");
  const [status, setStatus] = useState<VoiceHudStatusPayload | null>(null);
  const [draft, setDraft] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hovered, setHovered] = useState(false);

  const stateRef = useRef<HudVisualState>("holding");
  const pressedAtRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const barsRef = useRef<Array<HTMLElement | null>>([]);
  const smoothedRef = useRef<number[]>(new Array(10).fill(0.18));
  const rafRef = useRef(0);
  const timerRef = useRef(0);
  const autoHideRef = useRef(0);
  const cancelledRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  stateRef.current = state;

  const clearAutoHide = () => {
    if (autoHideRef.current) { window.clearTimeout(autoHideRef.current); autoHideRef.current = 0; }
  };

  const stopAudio = () => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; }
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = 0; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    if (ctxRef.current) { void ctxRef.current.close().catch(() => undefined); ctxRef.current = null; analyserRef.current = null; }
  };

  const cancelAll = () => {
    cancelledRef.current = true;
    clearAutoHide();
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try { recorderRef.current.stop(); } catch { /* noop */ }
    }
    recorderRef.current = null;
    chunksRef.current = [];
    stopAudio();
  };

  const emitStatus = (next: VoiceHudStatusPayload) => {
    setStatus(next);
    setState(next.phase);
    if (next.phase === "fallback-text") {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  };

  const animateWave = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    const weights = [0.55, 0.72, 0.88, 1, 1.08, 1.08, 1, 0.88, 0.72, 0.55];
    for (let i = 0; i < 10; i += 1) {
      const sample = (data[i * 2 + 1] || 0) / 255;
      const target = Math.max(0.18, Math.min(1, sample * 1.45 * weights[i]));
      smoothedRef.current[i] += (target - smoothedRef.current[i]) * 0.34;
      const el = barsRef.current[i];
      if (el) el.style.height = `${Math.round(5 + smoothedRef.current[i] * 17)}px`;
    }
    rafRef.current = requestAnimationFrame(animateWave);
  };

  const startRecording = async () => {
    cancelAll();
    cancelledRef.current = false;
    chunksRef.current = [];
    pressedAtRef.current = Date.now();
    setElapsedSec(0);
    setDraft("");
    setStatus(null);
    setState("holding");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (cancelledRef.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      streamRef.current = stream;
      try {
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        ctxRef.current = ctx;
        analyserRef.current = analyser;
        animateWave();
      } catch { /* audio visualization optional */ }

      timerRef.current = window.setInterval(() => {
        setElapsedSec((Date.now() - pressedAtRef.current) / 1000);
      }, 250);

      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.start(80);
      recorderRef.current = recorder;
    } catch {
      emitStatus({
        phase: "fallback-text",
        placeholder: zh ? "未开启麦克风，直接输入指令…" : "Mic unavailable — type command…",
      });
    }
  };

  const stopAndSubmit = async () => {
    const recorder = recorderRef.current;
    if (!recorder) {
      if (stateRef.current === "holding" || stateRef.current === "locked") {
        emitStatus({ phase: "fallback-text", placeholder: zh ? "输入指令或刚刚做了什么…" : "Type what to add or log…" });
      }
      return;
    }
    recorderRef.current = null;
    const durationMs = Date.now() - pressedAtRef.current;
    emitStatus({ phase: "transcribing" });
    await new Promise<void>((resolve) => {
      recorder.addEventListener("stop", () => resolve(), { once: true });
      try { recorder.stop(); } catch { resolve(); }
    });
    stopAudio();
    if (cancelledRef.current || chunksRef.current.length === 0 || durationMs < 220) {
      onClose();
      return;
    }
    try {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      const wavBase64 = await recordBlobToWavBase64(blob);
      await runVoiceAudioToCommand({ audioBase64: wavBase64, mimeType: "audio/wav", durationMs }, host, emitStatus);
    } catch {
      emitStatus({ phase: "fallback-text", placeholder: zh ? "音频处理失败，改用文字…" : "Audio failed — type command…" });
    } finally {
      chunksRef.current = [];
    }
  };

  useEffect(() => {
    if (!open) { cancelAll(); return; }
    void startRecording();
    return () => cancelAll();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!hovered && (state === "done" || state === "undone" || state === "error")) {
      clearAutoHide();
      autoHideRef.current = window.setTimeout(onClose, state === "undone" ? 2200 : 4500);
    }
    return clearAutoHide;
  }, [open, state, hovered, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyUp = (e: KeyboardEvent) => {
      if (stateRef.current !== "holding") return;
      const key = shortcut.split("+").pop()?.trim().toLowerCase() || "n";
      if (e.key === "Alt" || e.key.toLowerCase() === key || e.code === `Key${key.toUpperCase()}`) {
        const heldMs = Date.now() - pressedAtRef.current;
        if (heldMs < HOLD_THRESHOLD_MS) setState("locked");
        else void stopAndSubmit();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); cancelAll(); onClose(); return; }
      if (stateRef.current === "locked" && matchVoiceShortcut(e, shortcut)) {
        e.preventDefault();
        void stopAndSubmit();
      }
    };
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, shortcut, onClose]);

  if (!open || typeof document === "undefined") return null;

  const micIcon = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2" /><path d="M12 19v3" /></svg>;
  const checkIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path className="df-vhud-check" d="M5 13l4 4L19 7" /></svg>;
  const sendIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></svg>;
  const closeIcon = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;
  const keyIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" /></svg>;
  const alertIcon = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 8v5" /><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none" /></svg>;

  return createPortal(
    <div className={`df-vhud-stage${dark ? " is-dark" : ""}`}>
      <div
        className="df-vhud"
        data-state={state}
        role="status"
        aria-live="polite"
        onMouseEnter={() => { setHovered(true); clearAutoHide(); }}
        onMouseLeave={() => setHovered(false)}
      >
        {(state === "holding" || state === "locked") && (
          <div className="df-vhud-row">
            <span className="df-vhud-mic">{micIcon}</span>
            <div className="df-vhud-wave">
              {Array.from({ length: 10 }, (_, idx) => (
                <i key={idx} ref={(el) => { barsRef.current[idx] = el; }} />
              ))}
            </div>
            {state === "holding" && elapsedSec >= 1.5 && <span className="df-vhud-elapsed">{Math.floor(elapsedSec)}s</span>}
            {state === "locked" && (
              <>
                <button type="button" className="df-vhud-icon" aria-label={zh ? "改用文字" : "Type"} onClick={() => { cancelAll(); emitStatus({ phase: "fallback-text", placeholder: zh ? "输入指令或刚刚做了什么…" : "Type what to add or log…" }); }}>{keyIcon}</button>
                <button type="button" className="df-vhud-icon" aria-label={zh ? "取消" : "Cancel"} onClick={() => { cancelAll(); onClose(); }}>{closeIcon}</button>
                <button type="button" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"} onClick={() => void stopAndSubmit()}>{sendIcon}</button>
              </>
            )}
          </div>
        )}

        {(state === "transcribing" || state === "thinking") && (
          <div className="df-vhud-row">
            <span className="df-vhud-dot" />
            <div className="df-vhud-text">
              <div className="df-vhud-title">{state === "transcribing" ? (zh ? "正在识别…" : "Transcribing…") : (zh ? "正在执行…" : "Working…")}</div>
              {status?.transcript && <div className="df-vhud-sub">{status.transcript}</div>}
            </div>
          </div>
        )}

        {(state === "done" || state === "undone") && (
          <div className="df-vhud-row">
            <span className="df-vhud-badge is-sage">{checkIcon}</span>
            <div className="df-vhud-text">
              <div className="df-vhud-title">{state === "undone" ? (zh ? "已撤回" : "Undone") : (status?.summary || (zh ? "已完成" : "Done"))}</div>
              {state === "done" && status?.transcript && <div className="df-vhud-sub">{status.transcript}</div>}
            </div>
            <div className="df-vhud-actions">
              {state === "done" && status?.undoable && status.runId && (
                <button type="button" className="df-vhud-pill" onClick={() => void runVoiceHudAction({ type: "undo", runId: status.runId }, host, emitStatus)}>{zh ? "撤回" : "Undo"}</button>
              )}
              <button type="button" className="df-vhud-pill is-ghost" onClick={() => { host.openAiPanel(); onClose(); }}>{zh ? "打开" : "Open"}</button>
            </div>
          </div>
        )}

        {state === "confirm" && (
          <div className="df-vhud-stack">
            <div className="df-vhud-row">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text"><div className="df-vhud-title">{status?.summary || (zh ? "需要确认" : "Confirm")}</div></div>
            </div>
            <div className="df-vhud-actions is-end">
              <button type="button" className="df-vhud-pill is-ghost" onClick={() => { void runVoiceHudAction({ type: "reject", runId: status?.runId }, host, emitStatus); onClose(); }}>{zh ? "取消" : "Cancel"}</button>
              <button type="button" className="df-vhud-pill is-primary" onClick={() => { emitStatus({ phase: "thinking", transcript: status?.summary }); void runVoiceHudAction({ type: "confirm", runId: status?.runId }, host, emitStatus); }}>{zh ? "确认执行" : "Apply"}</button>
            </div>
          </div>
        )}

        {state === "clarify" && status?.clarifications?.[0] && (
          <div className="df-vhud-stack">
            <div className="df-vhud-row">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text"><div className="df-vhud-title">{status.clarifications[0].question}</div></div>
              <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>{closeIcon}</button>
            </div>
            <div className="df-vhud-chips">
              {status.clarifications[0].options.slice(0, 3).map((opt) => (
                <button key={opt} type="button" className="df-vhud-chip" onClick={() => void runVoiceHudAction({ type: "clarify", text: `${status.clarifications![0].question}\n${opt}` }, host, emitStatus)}>{opt}</button>
              ))}
              <button type="button" className="df-vhud-chip" onClick={() => { host.openAiPanel(); onClose(); }}>{zh ? "打开 AI" : "Open AI"}</button>
            </div>
          </div>
        )}

        {state === "fallback-text" && (
          <form className="df-vhud-form" onSubmit={(e) => {
            e.preventDefault();
            const text = draft.trim();
            if (!text) return;
            void runVoiceTextCommand(text, host, emitStatus);
          }}>
            <span className="df-vhud-mic is-sm">{keyIcon}</span>
            <input ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={status?.placeholder || (zh ? "输入指令，Enter 直接执行…" : "Type command, Enter to run…")} />
            <button type="submit" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
          </form>
        )}

        {state === "error" && (
          <div className="df-vhud-row">
            <span className="df-vhud-badge is-coral">{alertIcon}</span>
            <div className="df-vhud-text"><div className="df-vhud-title">{status?.error || (zh ? "执行失败" : "Failed")}</div></div>
            <button type="button" className="df-vhud-pill" onClick={() => emitStatus({ phase: "fallback-text", placeholder: zh ? "改用文字指令…" : "Type command…" })}>{zh ? "改用文字" : "Type"}</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
