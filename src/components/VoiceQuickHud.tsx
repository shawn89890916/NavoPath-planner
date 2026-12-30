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
const MIC_START_DELAY_MS = 180;

type HudVisualState = "holding" | "locked" | "transcribing" | "thinking" | "done" | "confirm" | "clarify" | "undone" | "fallback-text" | "error";

function parseVoiceShortcut(shortcut = "Alt+N") {
  const parts = shortcut.split("+").map((part) => part.trim().toLowerCase()).filter(Boolean);
  return {
    needAlt: parts.includes("alt") || parts.includes("option"),
    needCtrl: parts.includes("ctrl") || parts.includes("control"),
    needShift: parts.includes("shift"),
    needMeta: parts.includes("meta") || parts.includes("cmd") || parts.includes("command") || parts.includes("super"),
    keyToken: parts.find((part) => !["alt", "option", "ctrl", "control", "shift", "meta", "cmd", "command", "super"].includes(part)) || "",
  };
}

export function matchVoiceShortcut(event: KeyboardEvent, shortcut = "Alt+N"): boolean {
  const { needAlt, needCtrl, needShift, needMeta, keyToken } = parseVoiceShortcut(shortcut);
  if (!keyToken) return false;
  if (event.altKey !== needAlt || event.ctrlKey !== needCtrl || event.shiftKey !== needShift || event.metaKey !== needMeta) return false;
  const codeMatch = keyToken === "space"
    ? event.code === "Space"
    : keyToken.length === 1 && event.code === `Key${keyToken.toUpperCase()}`;
  const keyMatch = event.key.toLowerCase() === keyToken;
  return codeMatch || keyMatch;
}

export function matchesVoiceReleaseKey(event: KeyboardEvent, shortcut = "Alt+N"): boolean {
  const { needAlt, needCtrl, needShift, needMeta, keyToken } = parseVoiceShortcut(shortcut);
  if (!keyToken) return false;
  const key = event.key.toLowerCase();
  const code = event.code;
  const modifierMatch = (needAlt && (key === "alt" || key === "altgraph" || code === "AltLeft" || code === "AltRight"))
    || (needCtrl && (key === "control" || code === "ControlLeft" || code === "ControlRight"))
    || (needShift && (key === "shift" || code === "ShiftLeft" || code === "ShiftRight"))
    || (needMeta && (key === "meta" || code === "MetaLeft" || code === "MetaRight"));
  const expectedCode = keyToken === "space"
    ? "Space"
    : keyToken.length === 1
      ? `Key${keyToken.toUpperCase()}`
      : "";
  const keyMatch = key === keyToken || (Boolean(expectedCode) && code === expectedCode);
  return modifierMatch || keyMatch;
}

export default function VoiceQuickHud({
  open,
  lang,
  dark,
  shortcut = "Alt+N",
  pressedAt,
  shortcutReleased = false,
  host,
  onClose,
}: {
  open: boolean;
  lang: Language;
  dark: boolean;
  shortcut?: string;
  pressedAt?: number;
  shortcutReleased?: boolean;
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
  const micDelayRef = useRef(0);
  const autoHideRef = useRef(0);
  const cancelledRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const releaseHandledRef = useRef(false);
  const startSeqRef = useRef(0);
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
    stopRequestedRef.current = false;
    if (micDelayRef.current) { window.clearTimeout(micDelayRef.current); micDelayRef.current = 0; }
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

  const startRecording = async (mode: "holding" | "locked" = "holding") => {
    const seq = ++startSeqRef.current;
    cancelAll();
    cancelledRef.current = false;
    stopRequestedRef.current = false;
    releaseHandledRef.current = false;
    chunksRef.current = [];
    pressedAtRef.current = mode === "holding" ? (pressedAt || Date.now()) : Date.now();
    setElapsedSec(0);
    setDraft("");
    setStatus(null);
    setState(mode);

    if (mode === "holding") {
      await new Promise<void>((resolve) => {
        micDelayRef.current = window.setTimeout(() => { micDelayRef.current = 0; resolve(); }, MIC_START_DELAY_MS);
      });
      if (cancelledRef.current || seq !== startSeqRef.current) return;
      if (stopRequestedRef.current) { onClose(); return; }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (cancelledRef.current || stopRequestedRef.current || seq !== startSeqRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        if (stopRequestedRef.current && !cancelledRef.current && seq === startSeqRef.current) onClose();
        return;
      }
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
        const nextSec = (Date.now() - pressedAtRef.current) / 1000;
        if (nextSec >= 90) {
          void stopAndSubmit();
          return;
        }
        setElapsedSec(nextSec);
      }, 250);

      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.start(80);
      recorderRef.current = recorder;
    } catch {
      if (cancelledRef.current || stopRequestedRef.current || seq !== startSeqRef.current) return;
      emitStatus({
        phase: "fallback-text",
        placeholder: zh ? "未开启麦克风，直接输入指令…" : "Mic unavailable — type command…",
      });
    }
  };

  const stopAndSubmit = async () => {
    const recorder = recorderRef.current;
    if (!recorder) {
      stopRequestedRef.current = true;
      if (stateRef.current === "holding" || stateRef.current === "locked") {
        cancelAll();
        onClose();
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

  const handleHoldRelease = () => {
    if (stateRef.current !== "holding" || releaseHandledRef.current) return;
    releaseHandledRef.current = true;
    const heldMs = Date.now() - pressedAtRef.current;
    if (heldMs < HOLD_THRESHOLD_MS) {
      cancelAll();
      emitStatus({ phase: "fallback-text", placeholder: zh ? "输入指令，Enter 直接执行…" : "Type a command, Enter to run…" });
      return;
    }
    void stopAndSubmit();
  };

  useEffect(() => {
    if (!open) { cancelAll(); return; }
    void startRecording("holding");
    return () => cancelAll();
  }, [open]);

  useEffect(() => {
    if (!open || !shortcutReleased) return;
    handleHoldRelease();
  }, [open, shortcutReleased]);

  useEffect(() => {
    if (!open) return;
    if (!hovered && (state === "done" || state === "undone" || state === "error")) {
      clearAutoHide();
      const replyLen = state === "done" ? (status?.reply || "").trim().length : 0;
      const delay = replyLen > 40
        ? Math.min(18000, Math.max(7000, replyLen * 65))
        : (state === "undone" ? 2200 : 4500);
      autoHideRef.current = window.setTimeout(onClose, delay);
    }
    return clearAutoHide;
  }, [open, state, hovered, onClose, status?.reply]);

  useEffect(() => {
    if (!open) return;
    const onKeyUp = (e: KeyboardEvent) => {
      if (stateRef.current !== "holding") return;
      if (matchesVoiceReleaseKey(e, shortcut)) handleHoldRelease();
    };
    const onBlur = () => {
      if (stateRef.current === "holding") handleHoldRelease();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden" && stateRef.current === "holding") handleHoldRelease();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); cancelAll(); onClose(); return; }
      if (matchVoiceShortcut(e, shortcut)) {
        if (stateRef.current === "locked" || (stateRef.current === "holding" && Date.now() - pressedAtRef.current >= HOLD_THRESHOLD_MS)) {
          e.preventDefault();
          void stopAndSubmit();
        }
      }
    };
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [open, shortcut, onClose]);

  if (!open || typeof document === "undefined") return null;

  const micIcon = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2" /><path d="M12 19v3" /></svg>;
  const checkIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path className="df-vhud-check" d="M5 13l4 4L19 7" /></svg>;
  const sendIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></svg>;
  const closeIcon = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;
  const keyIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" /></svg>;
  const alertIcon = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 8v5" /><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none" /></svg>;

  const showElapsed = state === "holding" && elapsedSec >= 1.5;
  const fullReply = (status?.reply || "").trim();
  const titleText = state === "undone" ? (zh ? "已撤回" : "Undone") : (status?.summary || (zh ? "已完成" : "Done"));
  const showExpandedDone = state === "done" && fullReply.length > 0 && fullReply !== titleText;
  const showExpandedConfirm = state === "confirm" && fullReply.length > 0;
  const clarifyQuestion = status?.clarifications?.[0]?.question || "";
  const showExpandedClarify = state === "clarify" && fullReply.length > 0 && fullReply !== clarifyQuestion;
  const isExpanded = showExpandedDone || showExpandedConfirm || showExpandedClarify;

  return createPortal(
    <div className={`df-vhud-stage${dark ? " is-dark" : ""}`}>
      <div
        className="df-vhud"
        data-state={state}
        data-has-elapsed={showElapsed ? "true" : undefined}
        data-expanded={isExpanded ? "true" : undefined}
        role="status"
        aria-live="polite"
        onMouseEnter={() => { setHovered(true); clearAutoHide(); }}
        onMouseLeave={() => setHovered(false)}
      >
        {(state === "holding" || state === "locked") && (
          <div className="df-vhud-row">
            {state === "holding" ? (
              <button
                type="button"
                className="df-vhud-mic"
                aria-label={zh ? "停止并发送" : "Stop and send"}
                onClick={() => void stopAndSubmit()}
              >
                {micIcon}
              </button>
            ) : (
              <span className="df-vhud-mic">{micIcon}</span>
            )}
            <div className="df-vhud-wave">
              {Array.from({ length: 10 }, (_, idx) => (
                <i key={idx} ref={(el) => { barsRef.current[idx] = el; }} />
              ))}
            </div>
            {showElapsed && <span className="df-vhud-elapsed">{Math.floor(elapsedSec)}s</span>}
            {state === "locked" && (
              <div className="df-vhud-actions">
                <button type="button" className="df-vhud-icon" aria-label={zh ? "改用文字" : "Type"} onClick={() => { cancelAll(); emitStatus({ phase: "fallback-text", placeholder: zh ? "输入指令，Enter 直接执行…" : "Type a command, Enter to run…" }); }}>{keyIcon}</button>
                <button type="button" className="df-vhud-icon" aria-label={zh ? "取消" : "Cancel"} onClick={() => { cancelAll(); onClose(); }}>{closeIcon}</button>
                <button type="button" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"} onClick={() => void stopAndSubmit()}>{sendIcon}</button>
              </div>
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
          showExpandedDone ? (
            <div className="df-vhud-stack">
              <div className="df-vhud-row">
                <span className="df-vhud-badge is-sage">{checkIcon}</span>
                <div className="df-vhud-text">
                  <div className="df-vhud-title">{titleText}</div>
                </div>
                <div className="df-vhud-actions">
                  {status?.undoable && status.runId && (
                    <button type="button" className="df-vhud-pill" onClick={() => void runVoiceHudAction({ type: "undo", runId: status.runId, conversationId: status.conversationId }, host, emitStatus)}>{zh ? "撤回" : "Undo"}</button>
                  )}
                  <button type="button" className="df-vhud-pill is-ghost" onClick={() => { host.openAiPanel(status?.conversationId); onClose(); }}>{zh ? "打开" : "Open"}</button>
                  <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>{closeIcon}</button>
                </div>
              </div>
              {status?.transcript && <div className="df-vhud-prompt">{status.transcript}</div>}
              <div className="df-vhud-reply">{fullReply}</div>
            </div>
          ) : (
            <div className="df-vhud-row">
              <span className="df-vhud-badge is-sage">{checkIcon}</span>
              <div className="df-vhud-text">
                <div className="df-vhud-title">{titleText}</div>
                {state === "done" && status?.transcript && <div className="df-vhud-sub">{status.transcript}</div>}
              </div>
              <div className="df-vhud-actions">
                {state === "done" && status?.undoable && status.runId && (
                  <button type="button" className="df-vhud-pill" onClick={() => void runVoiceHudAction({ type: "undo", runId: status.runId, conversationId: status.conversationId }, host, emitStatus)}>{zh ? "撤回" : "Undo"}</button>
                )}
                <button type="button" className="df-vhud-pill is-ghost" onClick={() => { host.openAiPanel(status?.conversationId); onClose(); }}>{zh ? "打开" : "Open"}</button>
              </div>
            </div>
          )
        )}

        {state === "confirm" && (
          <div className="df-vhud-stack">
            <div className="df-vhud-row">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text"><div className="df-vhud-title">{status?.summary || (zh ? "需要确认" : "Confirm")}</div></div>
            </div>
            {showExpandedConfirm && <div className="df-vhud-reply">{fullReply}</div>}
            <div className="df-vhud-actions is-end">
              <button type="button" className="df-vhud-pill is-ghost" onClick={() => { void runVoiceHudAction({ type: "reject", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus); onClose(); }}>{zh ? "取消" : "Cancel"}</button>
              <button type="button" className="df-vhud-pill is-primary" onClick={() => { emitStatus({ phase: "thinking", transcript: status?.summary, conversationId: status?.conversationId }); void runVoiceHudAction({ type: "confirm", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus); }}>{zh ? "确认执行" : "Apply"}</button>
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
            {showExpandedClarify && <div className="df-vhud-reply">{fullReply}</div>}
            <div className="df-vhud-chips">
              {status.clarifications[0].options.slice(0, 3).map((opt) => (
                <button key={opt} type="button" className="df-vhud-chip" onClick={() => void runVoiceHudAction({ type: "clarify", text: `${status.clarifications![0].question}\n${opt}`, conversationId: status?.conversationId }, host, emitStatus)}>{opt}</button>
              ))}
              <button type="button" className="df-vhud-chip" onClick={() => { host.openAiPanel(status?.conversationId); onClose(); }}>{zh ? "打开 AI" : "Open AI"}</button>
            </div>
          </div>
        )}

        {state === "fallback-text" && (
          <form className="df-vhud-form" onSubmit={(e) => {
            e.preventDefault();
            const text = draft.trim();
            if (!text) return;
            void runVoiceTextCommand(text, host, emitStatus, { conversationId: status?.conversationId });
          }}>
            <button
              type="button"
              className="df-vhud-icon"
              aria-label={zh ? "改用语音" : "Switch to voice"}
              title={zh ? "改用语音" : "Switch to voice"}
              onClick={() => void startRecording("locked")}
            >
              {micIcon}
            </button>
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
