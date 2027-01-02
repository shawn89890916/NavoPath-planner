import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AgentAppliedAction, Language } from "../types";
import {
  getStickyVoiceConversationId,
  recordBlobToWavBase64,
  resetStickyVoiceConversation,
  runVoiceAudioToCommand,
  runVoiceHudAction,
  runVoiceTextCommand,
  type VoiceHudHost,
  type VoiceHudStatusPayload,
} from "../voiceHudBridge";
import {
  buildUniversalSuggestions,
  type UniversalSuggestionItem,
} from "../utils/universalCommandSkills";
import "./VoiceQuickHud.css";

const AiMarkdown = lazy(() => import("./AiMarkdown"));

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

const OP_LABEL: Record<string, [string, string]> = {
  create: ["新增", "Added"],
  update: ["更新", "Updated"],
  schedule: ["排程", "Scheduled"],
  reschedule: ["改期", "Moved"],
  unschedule: ["取消排程", "Unscheduled"],
  complete: ["完成", "Done"],
  checkin: ["打卡", "Checked in"],
  append_subtasks: ["子任务", "Subtasks"],
  archive: ["归档", "Archived"],
  delete: ["删除", "Deleted"],
  skip_occurrence: ["停课", "Skipped"],
  reschedule_occurrence: ["调课", "Moved"],
  set_holidays: ["假期", "Holidays"],
  set_day_swap: ["调休", "Swapped"],
  navigate: ["跳转", "Opened"],
  ui_action: ["操作", "Action"],
  start: ["专注", "Started"],
  pause: ["暂停", "Paused"],
};

export default function VoiceQuickHud({
  open,
  lang,
  dark,
  shortcut = "Alt+N",
  contextLabel,
  pressedAt,
  shortcutReleased = false,
  retriggerSeq = 0,
  retriggerAt = 0,
  retriggerReleased = false,
  host,
  onClose,
}: {
  open: boolean;
  lang: Language;
  dark: boolean;
  shortcut?: string;
  contextLabel?: string;
  pressedAt?: number;
  shortcutReleased?: boolean;
  retriggerSeq?: number;
  retriggerAt?: number;
  retriggerReleased?: boolean;
  host: VoiceHudHost;
  onClose: () => void;
}) {
  const zh = lang === "zh";
  const [state, setState] = useState<HudVisualState>("holding");
  const [status, setStatus] = useState<VoiceHudStatusPayload | null>(null);
  const [inlineVoiceMode, setInlineVoiceMode] = useState<"none" | "holding" | "locked" | "processing">("none");
  const [inlineProcessingText, setInlineProcessingText] = useState("");
  const [undoBusy, setUndoBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [followUpFocused, setFollowUpFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hovered, setHovered] = useState(false);

  const hudRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<HudVisualState>("holding");
  const inlineVoiceRef = useRef<"none" | "holding" | "locked" | "processing">("none");
  const conversationIdRef = useRef<string>(getStickyVoiceConversationId());
  const pressedAtRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const barsRef = useRef<Array<HTMLElement | null>>([]);
  const smoothedRef = useRef<number[]>(new Array(12).fill(0.18));
  const rafRef = useRef(0);
  const timerRef = useRef(0);
  const micDelayRef = useRef(0);
  const autoHideRef = useRef(0);
  const cancelledRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const releaseHandledRef = useRef(false);
  const startSeqRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const followUpRef = useRef<HTMLInputElement>(null);

  stateRef.current = state;
  inlineVoiceRef.current = inlineVoiceMode;
  if (status?.conversationId) conversationIdRef.current = status.conversationId;

  const suggestions = useMemo(() => {
    if (state !== "fallback-text") return [];
    return buildUniversalSuggestions(draft, host.getData(), host.getSettings(), lang, host.getActiveContext?.());
  }, [state, draft, lang]);

  useEffect(() => {
    setActiveIndex(0);
  }, [draft, state]);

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
    if (next.conversationId) conversationIdRef.current = next.conversationId;
    if (inlineVoiceRef.current === "processing" && (next.phase === "transcribing" || next.phase === "thinking")) {
      setInlineProcessingText(next.phase === "transcribing"
        ? (zh ? "正在识别语音…" : "Transcribing…")
        : (next.transcript ? `${zh ? "正在执行：" : "Running: "}${next.transcript}` : (zh ? "正在执行…" : "Working…")));
      return;
    }
    setInlineVoiceMode("none");
    setInlineProcessingText("");
    setUndoBusy(false);
    setStatus(next);
    setState(next.phase);
    if (next.phase === "fallback-text") {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    } else if (next.phase === "done" || next.phase === "error") {
      setFollowUp("");
    }
  };

  const submitCommand = (rawText: string, options?: { conversationId?: string }) => {
    const clean = rawText.trim();
    if (!clean) return;
    setDraft("");
    setFollowUp("");
    void runVoiceTextCommand(clean, host, emitStatus, { conversationId: options?.conversationId || conversationIdRef.current });
  };

  const chooseSuggestion = (item: UniversalSuggestionItem) => {
    if (item.skill && (host.executeLocalSkill || host.localOps)) {
      void runVoiceTextCommand(item.commandText || item.title, host, emitStatus, { conversationId: status?.conversationId });
      return;
    }
    if (item.commandText?.endsWith(" ")) {
      setDraft(item.commandText);
      inputRef.current?.focus();
      return;
    }
    if (item.searchResult?.focusTarget) {
      host.focusEntity?.({
        entity: item.searchResult.kind,
        targetId: item.searchResult.focusTarget.taskId,
        date: item.searchResult.focusTarget.date,
        start: item.searchResult.focusTarget.time,
      });
      onClose();
      return;
    }
    if (item.searchResult?.kind === "setting") {
      submitCommand(item.title.startsWith("/") ? item.title : (zh ? "打开设置" : "open settings"));
      return;
    }
    submitCommand(item.commandText || item.title, { conversationId: status?.conversationId });
  };

  const animateWave = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    const weights = [0.48, 0.65, 0.82, 0.96, 1.08, 1.15, 1.15, 1.08, 0.96, 0.82, 0.65, 0.48];
    let sum = 0;
    for (let i = 0; i < 12; i += 1) {
      const sample = (data[Math.min(data.length - 1, i + 1)] || 0) / 255;
      sum += sample;
      const target = Math.max(0.16, Math.min(1, sample * 1.65 * weights[i]));
      smoothedRef.current[i] += (target - smoothedRef.current[i]) * 0.36;
      const el = barsRef.current[i];
      if (el) el.style.height = `${Math.round(5 + smoothedRef.current[i] * 19)}px`;
    }
    const energy = Math.min(1, Math.max(0.08, (sum / 12) * 2.1));
    hudRef.current?.style.setProperty("--vhud-energy", energy.toFixed(3));
    rafRef.current = requestAnimationFrame(animateWave);
  };

  const startInlineRecording = async (mode: "holding" | "locked", triggerTime?: number) => {
    const seq = ++startSeqRef.current;
    cancelAll();
    cancelledRef.current = false;
    stopRequestedRef.current = false;
    releaseHandledRef.current = false;
    chunksRef.current = [];
    pressedAtRef.current = triggerTime || Date.now();
    setElapsedSec(0);
    setInlineVoiceMode(mode);
    setInlineProcessingText("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (cancelledRef.current || stopRequestedRef.current || seq !== startSeqRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        if (stopRequestedRef.current && seq === startSeqRef.current) setInlineVoiceMode("none");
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
        if (nextSec >= 90) { void stopAndSubmit(); return; }
        setElapsedSec(nextSec);
      }, 250);

      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.start(80);
      recorderRef.current = recorder;
    } catch {
      if (cancelledRef.current || seq !== startSeqRef.current) return;
      setInlineVoiceMode("none");
    }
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
        placeholder: zh ? "未开启麦克风，直接输入指令或 / 技能…" : "Mic unavailable — type a command or / skill…",
      });
    }
  };

  const stopAndSubmit = async () => {
    const isInline = inlineVoiceRef.current === "holding" || inlineVoiceRef.current === "locked";
    const recorder = recorderRef.current;
    if (!recorder) {
      stopRequestedRef.current = true;
      if (isInline) {
        cancelAll();
        setInlineVoiceMode("none");
      } else if (stateRef.current === "holding" || stateRef.current === "locked") {
        cancelAll();
        onClose();
      }
      return;
    }
    recorderRef.current = null;
    const durationMs = Date.now() - pressedAtRef.current;
    if (isInline) {
      setInlineVoiceMode("processing");
      setInlineProcessingText(zh ? "正在识别语音…" : "Transcribing…");
    } else {
      emitStatus({ phase: "transcribing" });
    }
    await new Promise<void>((resolve) => {
      recorder.addEventListener("stop", () => resolve(), { once: true });
      try { recorder.stop(); } catch { resolve(); }
    });
    stopAudio();
    if (cancelledRef.current || chunksRef.current.length === 0 || durationMs < 220) {
      if (isInline) setInlineVoiceMode("none");
      else onClose();
      return;
    }
    try {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      const wavBase64 = await recordBlobToWavBase64(blob);
      await runVoiceAudioToCommand({ audioBase64: wavBase64, mimeType: "audio/wav", durationMs, conversationId: conversationIdRef.current }, host, emitStatus);
    } catch {
      setInlineVoiceMode("none");
      emitStatus({ phase: "fallback-text", placeholder: zh ? "音频处理失败，改用文字…" : "Audio failed — type command…" });
    } finally {
      chunksRef.current = [];
    }
  };

  const handleHoldRelease = () => {
    if (inlineVoiceRef.current === "holding") {
      const heldMs = Date.now() - pressedAtRef.current;
      if (heldMs < HOLD_THRESHOLD_MS) {
        cancelAll();
        setInlineVoiceMode("none");
        if (stateRef.current === "fallback-text" && !draft.trim()) {
          onClose();
        } else {
          window.setTimeout(() => (followUpRef.current || inputRef.current)?.focus(), 10);
        }
        return;
      }
      void stopAndSubmit();
      return;
    }
    if (stateRef.current !== "holding" || releaseHandledRef.current) return;
    releaseHandledRef.current = true;
    const heldMs = Date.now() - pressedAtRef.current;
    if (heldMs < HOLD_THRESHOLD_MS) {
      cancelAll();
      emitStatus({ phase: "fallback-text", placeholder: zh ? "输入任何指令，Enter 直接执行（/ 查看技能）…" : "Type any command, Enter to run (/ for skills)…" });
      return;
    }
    void stopAndSubmit();
  };

  useEffect(() => {
    if (!open || !retriggerSeq) return;
    if (inlineVoiceRef.current === "locked") {
      void stopAndSubmit();
    } else if (stateRef.current === "locked") {
      void stopAndSubmit();
    } else if (stateRef.current === "done" || stateRef.current === "error" || stateRef.current === "clarify" || stateRef.current === "fallback-text") {
      void startInlineRecording("holding", retriggerAt);
    }
  }, [retriggerSeq]);

  useEffect(() => {
    if (!open || !retriggerReleased) return;
    if (inlineVoiceRef.current === "holding") handleHoldRelease();
  }, [open, retriggerReleased, retriggerSeq]);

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
    const hasRichReply = Boolean((status?.markdownReply || status?.reply || "").trim());
    const hasReceipts = Boolean(status?.applied?.length);
    if (!hovered && !followUpFocused && inlineVoiceMode === "none" && state === "undone") {
      clearAutoHide();
      autoHideRef.current = window.setTimeout(onClose, 2200);
    }
    return clearAutoHide;
  }, [open, state, hovered, followUpFocused, inlineVoiceMode, onClose]);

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
      if (stateRef.current === "confirm") {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          emitStatus({ phase: "thinking", transcript: status?.summary, conversationId: status?.conversationId });
          void runVoiceHudAction({ type: "confirm", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus);
        }
        return;
      }
      if (stateRef.current === "clarify" && status?.clarifications?.[0] && !["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName || "")) {
        const idx = Number(e.key) - 1;
        const opt = status.clarifications[0].options[idx];
        if (idx >= 0 && idx < 3 && opt) {
          e.preventDefault();
          void runVoiceHudAction({ type: "clarify", text: `${status.clarifications[0].question}\n${opt}`, conversationId: status?.conversationId }, host, emitStatus);
        }
        return;
      }
      if (matchVoiceShortcut(e, shortcut)) {
        if (stateRef.current === "locked" || (stateRef.current === "holding" && Date.now() - pressedAtRef.current >= HOLD_THRESHOLD_MS)) {
          e.preventDefault();
          void stopAndSubmit();
        } else if (stateRef.current === "fallback-text") {
          e.preventDefault();
          cancelAll();
          onClose();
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
  }, [open, shortcut, onClose, status]);

  if (!open || typeof document === "undefined") return null;

  const micIcon = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2" /><path d="M12 19v3" /></svg>;
  const checkIcon = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path className="df-vhud-check" d="M5 13l4 4L19 7" /></svg>;
  const sendIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></svg>;
  const closeIcon = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;
  const keyIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" /></svg>;
  const alertIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 8v5" /><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none" /></svg>;

  const showElapsed = state === "holding" && elapsedSec >= 1.5;
  const voiceActive = state === "holding" || state === "locked" || state === "transcribing" || state === "thinking" || inlineVoiceMode !== "none";
  const displayMd = (status?.markdownReply || status?.reply || "").trim();
  const titleText = state === "undone" ? (zh ? "已撤回" : "Undone") : (status?.summary || (zh ? "已完成" : "Done"));
  const appliedList: AgentAppliedAction[] = Array.isArray(status?.applied) ? status!.applied! : [];
  const showBody = (state === "done" && (appliedList.length > 0 || (displayMd && displayMd !== titleText)))
    || (state === "confirm" && Boolean(displayMd || status?.pending?.length))
    || (state === "clarify");
  const canUndo = state === "done" && status?.undoable && (status.runId || status.localUndoId);

  const renderWaveBars = () => (
    <div className="df-vhud-wave">
      {Array.from({ length: 12 }, (_, idx) => (
        <i key={idx} ref={(el) => { barsRef.current[idx] = el; }} />
      ))}
    </div>
  );

  const renderInlineVoiceStrip = (fallback: React.ReactNode) => {
    if (inlineVoiceMode === "holding") {
      return (
        <div className="df-vhud-inline-voice">
          <button type="button" className="df-vhud-orb" aria-label={zh ? "停止并发送" : "Stop and send"} onClick={() => void stopAndSubmit()}>{micIcon}</button>
          {renderWaveBars()}
          {elapsedSec >= 1 && <span className="df-vhud-elapsed">{Math.floor(elapsedSec)}s</span>}
        </div>
      );
    }
    if (inlineVoiceMode === "locked") {
      return (
        <div className="df-vhud-inline-voice">
          <span className="df-vhud-orb">{micIcon}</span>
          {renderWaveBars()}
          <div className="df-vhud-actions">
            <button type="button" className="df-vhud-icon is-round" aria-label={zh ? "取消" : "Cancel"} onClick={() => { cancelAll(); setInlineVoiceMode("none"); }}>{closeIcon}</button>
            <button type="button" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"} onClick={() => void stopAndSubmit()}>{sendIcon}</button>
          </div>
        </div>
      );
    }
    if (inlineVoiceMode === "processing") {
      return (
        <div className="df-vhud-inline-voice">
          <span className="df-vhud-orb is-sm" />
          <span className="df-vhud-inline-label">{inlineProcessingText || (zh ? "正在识别并执行…" : "Transcribing & running…")}</span>
        </div>
      );
    }
    return fallback;
  };

  return createPortal(
    <div className={`df-vhud-stage${dark ? " is-dark" : ""}`}>
      <div
        ref={hudRef}
        className="df-vhud"
        data-state={state}
        data-voice-active={voiceActive ? "true" : undefined}
        data-has-elapsed={showElapsed ? "true" : undefined}
        data-expanded={showBody ? "true" : undefined}
        role="status"
        aria-live="polite"
        onMouseEnter={() => { setHovered(true); clearAutoHide(); }}
        onMouseLeave={() => setHovered(false)}
      >
        {(state === "holding" || state === "locked") && (
          <div className="df-vhud-row">
            {state === "holding" ? (
              <button type="button" className="df-vhud-orb" aria-label={zh ? "停止并发送" : "Stop and send"} onClick={() => void stopAndSubmit()}>{micIcon}</button>
            ) : (
              <span className="df-vhud-orb">{micIcon}</span>
            )}
            {renderWaveBars()}
            {showElapsed && <span className="df-vhud-elapsed">{Math.floor(elapsedSec)}s</span>}
            {state === "locked" && (
              <div className="df-vhud-actions">
                <button type="button" className="df-vhud-icon is-round" aria-label={zh ? "改用文字" : "Type"} onClick={() => { cancelAll(); emitStatus({ phase: "fallback-text" }); }}>{keyIcon}</button>
                <button type="button" className="df-vhud-icon is-round" aria-label={zh ? "取消" : "Cancel"} onClick={() => { cancelAll(); onClose(); }}>{closeIcon}</button>
                <button type="button" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"} onClick={() => void stopAndSubmit()}>{sendIcon}</button>
              </div>
            )}
          </div>
        )}

        {(state === "transcribing" || state === "thinking") && (
          <>
            <div className="df-vhud-ribbon" />
            <div className="df-vhud-row df-vhud-thinking-row">
              <span className="df-vhud-orb is-sm" />
              <div className="df-vhud-text">
                <div className="df-vhud-title">{state === "transcribing" ? (zh ? "正在识别语音…" : "Transcribing…") : (zh ? "正在执行…" : "Working…")}</div>
                {status?.transcript && <div className="df-vhud-sub">{status.transcript}</div>}
              </div>
            </div>
          </>
        )}

        {(state === "done" || state === "undone") && (
          <>
            <div className={`df-vhud-card-head${showBody ? "" : " is-compact"}`}>
              <span className="df-vhud-badge is-sage">{checkIcon}</span>
              <div className="df-vhud-text">
                <div className="df-vhud-title">{titleText}</div>
                {state === "done" && status?.transcript && <div className="df-vhud-prompt">{status.transcript}</div>}
              </div>
              <div className="df-vhud-actions">
                {canUndo && (
                  <button
                    type="button"
                    className="df-vhud-pill"
                    disabled={undoBusy}
                    onClick={() => {
                      setUndoBusy(true);
                      void runVoiceHudAction({ type: "undo", runId: status?.runId, localUndoId: status?.localUndoId, conversationId: conversationIdRef.current }, host, emitStatus);
                    }}
                  >
                    {undoBusy ? (zh ? "撤回中…" : "Undoing…") : (zh ? "撤回" : "Undo")}
                  </button>
                )}
                {state === "done" && (
                  <button
                    type="button"
                    className="df-vhud-icon"
                    title={zh ? "新对话" : "New chat"}
                    aria-label={zh ? "新对话" : "New chat"}
                    onClick={() => {
                      conversationIdRef.current = resetStickyVoiceConversation();
                      setInlineVoiceMode("none");
                      emitStatus({ phase: "fallback-text", conversationId: conversationIdRef.current });
                    }}
                  >+</button>
                )}
                <button type="button" className="df-vhud-pill is-ghost" onClick={() => { host.openAiPanel(conversationIdRef.current); onClose(); }}>{zh ? "打开" : "Open"}</button>
                <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>{closeIcon}</button>
              </div>
            </div>
            {state === "done" && showBody && (
              <div className="df-vhud-card-body">
                {appliedList.length > 0 && (
                  <div className="df-vhud-receipts">
                    {appliedList.slice(0, 8).map((item) => {
                      const timeMeta = [item.date, item.start && item.end ? `${item.start}–${item.end}` : item.start].filter(Boolean).join(" ");
                      return (
                        <button
                          key={item.commandId}
                          type="button"
                          className="df-vhud-receipt"
                          onClick={() => {
                            if (host.focusEntity || host.localOps) {
                              void runVoiceHudAction({ type: "focus-entity", entity: item.entity, targetId: item.targetId, date: item.date, start: item.start }, host, emitStatus);
                            }
                            onClose();
                          }}
                        >
                          <span className="df-vhud-receipt-dot" style={item.color ? { background: item.color } : undefined} />
                          <span className="df-vhud-receipt-kind">{OP_LABEL[item.operation]?.[zh ? 0 : 1] || item.operation}</span>
                          <span className="df-vhud-receipt-title">{item.title}</span>
                          {(timeMeta || item.projectName || item.detail) && (
                            <span className="df-vhud-receipt-meta">{timeMeta || item.projectName || item.detail}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {displayMd && displayMd !== titleText && (
                  <div className="df-vhud-md">
                    <Suspense fallback={<div>{status?.reply || displayMd}</div>}>
                      <AiMarkdown>{displayMd}</AiMarkdown>
                    </Suspense>
                  </div>
                )}
              </div>
            )}
            {state === "done" && renderInlineVoiceStrip(
              <form
                className="df-vhud-followup"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitCommand(followUp, { conversationId: conversationIdRef.current });
                }}
              >
                <button type="button" className="df-vhud-icon" aria-label={zh ? "继续说" : "Voice follow-up"} title={zh ? `继续说（或长按 ${shortcut}）` : `Speak follow-up (or hold ${shortcut})`} onClick={() => void startInlineRecording("locked")}>{micIcon}</button>
                <input
                  ref={followUpRef}
                  value={followUp}
                  onFocus={() => { setFollowUpFocused(true); clearAutoHide(); }}
                  onBlur={() => setFollowUpFocused(false)}
                  onChange={(e) => setFollowUp(e.target.value)}
                  placeholder={zh ? `继续说或长按 ${shortcut} 追问…` : `Follow up or hold ${shortcut}…`}
                />
                <button type="submit" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
              </form>
            )}
          </>
        )}

        {state === "confirm" && (
          <>
            <div className="df-vhud-card-head">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text"><div className="df-vhud-title">{status?.summary || (zh ? "确认操作" : "Confirm")}</div></div>
              <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={() => { void runVoiceHudAction({ type: "reject", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus); onClose(); }}>{closeIcon}</button>
            </div>
            <div className="df-vhud-card-body">
              {status?.pending && status.pending.length > 0 && (
                <div className="df-vhud-confirm-list">
                  {status.pending.slice(0, 6).map((cmd) => (
                    <div key={cmd.id} className="df-vhud-confirm-item">
                      <strong>{OP_LABEL[cmd.operation]?.[zh ? 0 : 1] || cmd.operation} · {typeof cmd.values?.title === "string" ? cmd.values.title : cmd.entity}</strong>
                      {cmd.reason && <span>{cmd.reason}</span>}
                    </div>
                  ))}
                </div>
              )}
              {displayMd && (
                <div className="df-vhud-md">
                  <Suspense fallback={<div>{status?.reply || displayMd}</div>}>
                    <AiMarkdown>{displayMd}</AiMarkdown>
                  </Suspense>
                </div>
              )}
            </div>
            <div className="df-vhud-actions is-end">
              <button type="button" className="df-vhud-pill is-ghost" onClick={() => { void runVoiceHudAction({ type: "reject", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus); onClose(); }}>{zh ? "取消 (Esc)" : "Cancel (Esc)"}</button>
              <button type="button" className="df-vhud-pill is-primary" onClick={() => { emitStatus({ phase: "thinking", transcript: status?.summary, conversationId: status?.conversationId }); void runVoiceHudAction({ type: "confirm", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus); }}>{zh ? "确认执行 (↵)" : "Apply (↵)"}</button>
            </div>
          </>
        )}

        {state === "clarify" && status?.clarifications?.[0] && (
          <>
            <div className="df-vhud-card-head">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text"><div className="df-vhud-title">{status.clarifications[0].question}</div></div>
              <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>{closeIcon}</button>
            </div>
            <div className="df-vhud-card-body">
              {displayMd && displayMd !== status.clarifications[0].question && (
                <div className="df-vhud-md">
                  <Suspense fallback={<div>{status?.reply || displayMd}</div>}>
                    <AiMarkdown>{displayMd}</AiMarkdown>
                  </Suspense>
                </div>
              )}
              <div className="df-vhud-chips">
                {status.clarifications[0].options.slice(0, 3).map((opt, idx) => (
                  <button
                    key={opt}
                    type="button"
                    className="df-vhud-chip"
                    onClick={() => void runVoiceHudAction({ type: "clarify", text: `${status.clarifications![0].question}\n${opt}`, conversationId: status?.conversationId }, host, emitStatus)}
                  >
                    {idx + 1}. {opt}
                  </button>
                ))}
                <button type="button" className="df-vhud-chip" onClick={() => { host.openAiPanel(status?.conversationId); onClose(); }}>{zh ? "打开 AI" : "Open AI"}</button>
              </div>
            </div>
            <form
              className="df-vhud-followup"
              onSubmit={(e) => {
                e.preventDefault();
                if (!followUp.trim()) return;
                void runVoiceHudAction({ type: "clarify", text: `${status.clarifications![0].question}\n${followUp.trim()}`, conversationId: status?.conversationId }, host, emitStatus);
              }}
            >
              <input value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder={zh ? "或直接输入补充信息…" : "Or type your answer…"} />
              <button type="submit" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
            </form>
          </>
        )}

        {state === "fallback-text" && (
          <>
            <div className="df-vhud-meta-bar">
              <div className="df-vhud-meta-left">
                {contextLabel && <span className="df-vhud-ctx-pill">{contextLabel}</span>}
                <span className="df-vhud-meta-hint">{zh ? `按住 ${shortcut} 说话` : `Hold ${shortcut} to speak`}</span>
              </div>
              <div className="df-vhud-actions">
                <button
                  type="button"
                  className="df-vhud-icon"
                  title={zh ? "新对话" : "New chat"}
                  aria-label={zh ? "新对话" : "New chat"}
                  onClick={() => {
                    conversationIdRef.current = resetStickyVoiceConversation();
                    setInlineVoiceMode("none");
                    setDraft("");
                  }}
                >+</button>
                <span className="df-vhud-kbd">Esc</span>
                <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>{closeIcon}</button>
              </div>
            </div>
            {renderInlineVoiceStrip(
              <form
                className="df-vhud-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const picked = draft.trim() ? suggestions[activeIndex] : undefined;
                  if (picked && activeIndex > 0) chooseSuggestion(picked);
                  else if (draft.trim()) submitCommand(draft, { conversationId: conversationIdRef.current });
                  else if (suggestions[activeIndex]) chooseSuggestion(suggestions[activeIndex]);
                }}
              >
                <button type="button" className="df-vhud-icon is-round" aria-label={zh ? "改用语音" : "Switch to voice"} title={zh ? "改用语音" : "Switch to voice"} onClick={() => void startInlineRecording("locked")}>{micIcon}</button>
                <input
                  ref={inputRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (suggestions.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                      e.preventDefault();
                      setActiveIndex((idx) => (idx + (e.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
                    } else if (e.key === "Tab" && suggestions[activeIndex]?.commandText) {
                      e.preventDefault();
                      setDraft(suggestions[activeIndex].commandText!);
                    }
                  }}
                  placeholder={status?.placeholder || (zh ? "输入任何指令，Enter 直接执行（/ 查看技能）…" : "Type any command, Enter to run (/ for skills)…")}
                />
                <button type="submit" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
              </form>
            )}
            {suggestions.length > 0 && (
              <div className="df-vhud-suggestions" role="listbox">
                {suggestions.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    className="df-vhud-suggestion"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => chooseSuggestion(item)}
                  >
                    <span className={`df-vhud-suggestion-badge${item.skill ? " is-instant" : item.kind === "ai" ? " is-ai" : ""}`}>
                      {item.badge || (zh ? item.kind : item.kind)}
                    </span>
                    <span className="df-vhud-suggestion-main">
                      <strong>{item.title}</strong>
                      {item.subtitle && <small>{item.subtitle}</small>}
                    </span>
                    {item.shortcut && <span className="df-vhud-kbd">{item.shortcut}</span>}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {state === "error" && (
          <>
            <div className="df-vhud-card-head">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text"><div className="df-vhud-title">{status?.error || (zh ? "执行失败" : "Failed")}</div></div>
              <div className="df-vhud-actions">
                <button type="button" className="df-vhud-pill" onClick={() => emitStatus({ phase: "fallback-text" })}>{zh ? "重试" : "Retry"}</button>
                <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>{closeIcon}</button>
              </div>
            </div>
            <form
              className="df-vhud-followup"
              onSubmit={(e) => {
                e.preventDefault();
                submitCommand(followUp, { conversationId: status?.conversationId });
              }}
            >
              <input value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder={zh ? "换个说法或补充信息重试…" : "Rephrase or add details…"} />
              <button type="submit" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
            </form>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
