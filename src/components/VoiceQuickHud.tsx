import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AgentAppliedAction, Language } from "../types";
import {
  cancelActiveVoiceCommand,
  getStickyVoiceConversationId,
  recordBlobToWavBase64,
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
const MIC_START_DELAY_MS = 100;
const CLOSE_ANIMATION_MS = 210;
const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

function shouldOfferAiSettings(errorCode?: string, errorText?: string): boolean {
  if (errorCode && ["AI_AUTH", "AI_PROVIDER", "AI_NOT_CONFIGURED", "AI_RATE_LIMIT"].includes(errorCode)) return true;
  return /chatgpt|api\s*key|api\s*地址|授权|登录|模型|quota|额度/i.test(errorText || "");
}

function rectOf(el: Element | null | undefined) {
  if (!el || typeof el.getBoundingClientRect !== "function") return undefined;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : undefined;
}

function animateHeightMorph(el: HTMLElement | null, prevHeight: number) {
  if (!el || prevHeight <= 0 || typeof el.animate !== "function") return;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const nextHeight = el.getBoundingClientRect().height;
  if (Math.abs(nextHeight - prevHeight) < 2) return;
  for (const anim of el.getAnimations?.() || []) {
    if ((anim as Animation & { id?: string }).id === "vhud-morph") anim.cancel();
  }
  const anim = el.animate(
    [{ height: `${prevHeight}px` }, { height: `${nextHeight}px` }],
    { duration: 260, easing: MORPH_EASING },
  );
  (anim as Animation & { id?: string }).id = "vhud-morph";
}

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

function primaryTargetFromApplied(applied: AgentAppliedAction[]) {
  const first = applied.find((item) => item && (item.entity === "task" || item.entity === "course" || item.entity === "project" || item.date));
  if (!first) return undefined;
  return { entity: first.entity, targetId: first.targetId, date: first.date, start: first.start, title: first.title };
}

export default function VoiceQuickHud({
  open,
  lang,
  dark,
  shortcut = "Alt+N",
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
  const [inlineHint, setInlineHint] = useState("");
  const [undoBusy, setUndoBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [draft, setDraft] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [followUpFocused, setFollowUpFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [turnHistory, setTurnHistory] = useState<Array<{ transcript: string; summary: string; applied: AgentAppliedAction[]; runId: string; undoneIds: string[] }>>([]);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [undoneIds, setUndoneIds] = useState<string[]>([]);
  const [undoBusyCmd, setUndoBusyCmd] = useState<string>("");

  const hudRef = useRef<HTMLDivElement>(null);
  const closeAnimRef = useRef<Animation | null>(null);
  const statusRef = useRef<VoiceHudStatusPayload | null>(null);
  const undoneIdsRef = useRef<string[]>([]);
  undoneIdsRef.current = undoneIds;
  statusRef.current = status;
  const prevHeightRef = useRef(0);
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
  const smoothedRef = useRef<number[]>(new Array(9).fill(0.18));
  const wavePhaseRef = useRef(0);
  const rafRef = useRef(0);
  const maxTimerRef = useRef(0);
  const micDelayRef = useRef(0);
  const autoHideRef = useRef(0);
  const closeTimerRef = useRef(0);
  const closingRef = useRef(false);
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
    if (maxTimerRef.current) { window.clearTimeout(maxTimerRef.current); maxTimerRef.current = 0; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    if (ctxRef.current) { void ctxRef.current.close().catch(() => undefined); ctxRef.current = null; analyserRef.current = null; }
  };

  const cancelAll = () => {
    cancelledRef.current = true;
    stopRequestedRef.current = false;
    if (micDelayRef.current) { window.clearTimeout(micDelayRef.current); micDelayRef.current = 0; }
    clearAutoHide();
    if (closeTimerRef.current) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = 0; }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try { recorderRef.current.stop(); } catch { /* noop */ }
    }
    recorderRef.current = null;
    chunksRef.current = [];
    stopAudio();
  };

  const dismissLaunch = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    clearAutoHide();
    cancelAll();
    setLaunching(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = 0;
      onClose();
    }, 200);
  };

  const dismiss = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    clearAutoHide();
    cancelAll();
    setTurnHistory([]);
    setHistoryExpanded(false);
    setUndoneIds([]);
    setUndoBusyCmd("");
    const el = hudRef.current;
    const rect = el?.getBoundingClientRect?.();
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!el || !rect || reduced || typeof el.animate !== "function" || rect.width < 10) {
      setClosing(true);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = 0;
        onClose();
      }, 180);
      return;
    }
    el.classList.add("is-collapsing");
    const isCard = rect.width > 240 || rect.height > 52;
    const frames: Keyframe[] = isCard
      ? [
          { width: `${Math.round(rect.width)}px`, height: `${Math.round(rect.height)}px`, borderRadius: getComputedStyle(el).borderRadius, transform: "translateY(0) scale(1)", opacity: 1, offset: 0 },
          { width: "196px", height: "38px", borderRadius: "999px", transform: "translateY(-2px) scale(0.99)", opacity: 0.96, offset: 0.48 },
          { width: "168px", height: "34px", borderRadius: "999px", transform: "translateY(3px) scale(0.94)", opacity: 0.85, offset: 0.64 },
          { width: "112px", height: "24px", borderRadius: "999px", transform: "translateY(20px) scale(0.76)", opacity: 0, offset: 1 },
        ]
      : [
          { transform: "translateY(0) scale(1)", opacity: 1, offset: 0 },
          { transform: "translateY(-2px) scale(0.98)", opacity: 0.95, offset: 0.3 },
          { transform: "translateY(18px) scale(0.76)", opacity: 0, offset: 1 },
        ];
    const dur = isCard ? 285 : 175;
    if (closeAnimRef.current) { try { closeAnimRef.current.cancel(); } catch { /* noop */ } }
    const anim = el.animate(frames, { duration: dur, easing: MORPH_EASING, fill: "forwards" });
    closeAnimRef.current = anim;
    const finish = () => {
      if (closeTimerRef.current) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = 0; }
      closeAnimRef.current = null;
      onClose();
    };
    anim.onfinish = finish;
    closeTimerRef.current = window.setTimeout(finish, dur + 40);
  };

  const emitStatus = (next: VoiceHudStatusPayload) => {
    prevHeightRef.current = hudRef.current?.getBoundingClientRect?.().height || 0;
    if (next.conversationId) conversationIdRef.current = next.conversationId;
    if (next.phase === "partial-undone" && next.undoneCommandId) {
      const cmdId = next.undoneCommandId;
      setUndoBusyCmd("");
      if (next.runId && statusRef.current?.runId === next.runId) {
        setUndoneIds((prev) => prev.includes(cmdId) ? prev : [...prev, cmdId]);
      }
      setTurnHistory((prev) => prev.map((t) => t.runId === next.runId && !t.undoneIds.includes(cmdId) ? { ...t, undoneIds: [...t.undoneIds, cmdId] } : t));
      return;
    }
    if (inlineVoiceRef.current === "processing" && (next.phase === "transcribing" || next.phase === "thinking")) {
      setInlineProcessingText(next.phase === "transcribing"
        ? (zh ? "正在识别…" : "Transcribing…")
        : (next.transcript ? `${zh ? "正在执行：" : "Running: "}${next.transcript}` : (zh ? "正在执行…" : "Working…")));
      return;
    }
    const prevStatus = statusRef.current;
    if (next.phase === "done" && stateRef.current === "done" && prevStatus && (prevStatus.summary || prevStatus.applied?.length) && (!next.conversationId || !prevStatus.conversationId || next.conversationId === prevStatus.conversationId)) {
      setTurnHistory((prev) => [{
        transcript: prevStatus.transcript || "",
        summary: prevStatus.summary || (zh ? "已完成" : "Done"),
        applied: Array.isArray(prevStatus.applied) ? prevStatus.applied : [],
        runId: prevStatus.runId || "",
        undoneIds: undoneIdsRef.current,
      }, ...prev].slice(0, 4));
      setHistoryExpanded(false);
    }
    if (next.phase === "done") {
      setUndoneIds([]);
      setUndoBusyCmd("");
    }
    setInlineVoiceMode("none");
    setInlineProcessingText("");
    setInlineHint("");
    setUndoBusy(false);
    if (next.phase === "transcribing" || next.phase === "thinking" || next.phase === "undone") {
      setExpanded(false);
    }
    if (next.phase === "partial-undone") {
      setUndoBusyCmd("");
      return;
    }
    setStatus(next);
    setState(next.phase);
    if (next.phase === "fallback-text") {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    } else if (next.phase === "done" || next.phase === "error") {
      setFollowUp("");
    }
  };

  useLayoutEffect(() => {
    const el = hudRef.current;
    if (!open || !el) return;
    if (prevHeightRef.current > 0) {
      animateHeightMorph(el, prevHeightRef.current);
    }
    prevHeightRef.current = el.getBoundingClientRect?.().height || 0;
  }, [open, state, expanded, status, inlineVoiceMode, suggestions.length]);

  const toggleExpanded = () => {
    prevHeightRef.current = hudRef.current?.getBoundingClientRect?.().height || 0;
    setExpanded((v) => !v);
  };

  const submitCommand = (rawText: string, options?: { conversationId?: string }) => {
    const clean = rawText.trim();
    if (!clean) return;
    setDraft("");
    setFollowUp("");
    setInlineHint("");
    if (["done", "error", "clarify", "undone", "fallback-text"].includes(stateRef.current)) {
      setInlineVoiceMode("processing");
      setInlineProcessingText(`${zh ? "正在执行：" : "Running: "}${clean}`);
      clearAutoHide();
    }
    void runVoiceTextCommand(clean, host, emitStatus, { conversationId: options?.conversationId || conversationIdRef.current });
  };

  const chooseSuggestion = (item: UniversalSuggestionItem) => {
    if (item.skill && (host.executeLocalSkill || host.localOps)) {
      void runVoiceTextCommand(item.commandText || item.title, host, emitStatus, { conversationId: conversationIdRef.current });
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
      dismiss();
      return;
    }
    if (item.searchResult?.kind === "setting") {
      submitCommand(item.title.startsWith("/") ? item.title : (zh ? "打开设置" : "open settings"));
      return;
    }
    submitCommand(item.commandText || item.title, { conversationId: conversationIdRef.current });
  };

  const animateWave = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const freq = new Uint8Array(analyser.frequencyBinCount);
    const time = new Uint8Array(analyser.fftSize);
    analyser.getByteFrequencyData(freq);
    analyser.getByteTimeDomainData(time);
    let sq = 0;
    for (let i = 0; i < time.length; i += 1) {
      const v = (time[i] - 128) / 128;
      sq += v * v;
    }
    const rms = Math.min(1, Math.sqrt(sq / Math.max(1, time.length)) * 3.8);
    wavePhaseRef.current += 0.14;
    const weights = [0.45, 0.68, 0.88, 1.04, 1.16, 1.04, 0.88, 0.68, 0.45];
    let sum = 0;
    for (let i = 0; i < 9; i += 1) {
      const bin = (freq[Math.min(freq.length - 1, i + 1)] || 0) / 255;
      const idle = 0.14 + 0.08 * Math.sin(wavePhaseRef.current + i * 0.72);
      const live = Math.max(bin * 1.35, rms * 1.25) * weights[i];
      const target = Math.max(0.16, Math.min(1, Math.max(idle, live)));
      sum += live;
      smoothedRef.current[i] += (target - smoothedRef.current[i]) * 0.42;
      const el = barsRef.current[i];
      if (el) el.style.height = `${Math.round(5 + smoothedRef.current[i] * 18)}px`;
    }
    const energy = Math.min(1, Math.max(0.08, Math.max(rms, sum / 9)));
    hudRef.current?.style.setProperty("--vhud-energy", energy.toFixed(3));
    rafRef.current = requestAnimationFrame(animateWave);
  };

  const openMicGraph = (stream: MediaStream) => {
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
  };

  const startInlineRecording = async (mode: "holding" | "locked", triggerTime?: number) => {
    const seq = ++startSeqRef.current;
    cancelAll();
    cancelledRef.current = false;
    stopRequestedRef.current = false;
    releaseHandledRef.current = false;
    chunksRef.current = [];
    pressedAtRef.current = triggerTime || Date.now();
    setInlineVoiceMode(mode);
    setInlineProcessingText("");
    setInlineHint("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (cancelledRef.current || stopRequestedRef.current || seq !== startSeqRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        if (stopRequestedRef.current && seq === startSeqRef.current) {
          setInlineVoiceMode("none");
          setInlineHint(zh ? "按住稍久一点即可说话…" : "Hold a beat longer to speak…");
        }
        return;
      }
      streamRef.current = stream;
      openMicGraph(stream);
      maxTimerRef.current = window.setTimeout(() => { void stopAndSubmit(); }, 90_000);

      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.start(80);
      recorderRef.current = recorder;
    } catch {
      if (cancelledRef.current || seq !== startSeqRef.current) return;
      setInlineVoiceMode("none");
      setInlineHint(zh ? "未开启麦克风，可直接输入…" : "Mic unavailable — type here…");
    }
  };

  const startRecording = async (mode: "holding" | "locked" = "holding") => {
    const seq = ++startSeqRef.current;
    cancelAll();
    closingRef.current = false;
    setClosing(false);
    cancelledRef.current = false;
    stopRequestedRef.current = false;
    releaseHandledRef.current = false;
    chunksRef.current = [];
    pressedAtRef.current = mode === "holding" ? (pressedAt || Date.now()) : Date.now();
    setDraft("");
    setInlineHint("");
    setStatus(null);
    setState(mode);

    if (mode === "holding") {
      await new Promise<void>((resolve) => {
        micDelayRef.current = window.setTimeout(() => { micDelayRef.current = 0; resolve(); }, MIC_START_DELAY_MS);
      });
      if (cancelledRef.current || seq !== startSeqRef.current) return;
      if (stopRequestedRef.current) {
        emitStatus({
          phase: "fallback-text",
          placeholder: zh ? "没听清，试试下面推荐或直接输入…" : "Didn't catch that — pick a suggestion or type…",
        });
        return;
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (cancelledRef.current || stopRequestedRef.current || seq !== startSeqRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        if (stopRequestedRef.current && !cancelledRef.current && seq === startSeqRef.current) {
          emitStatus({
            phase: "fallback-text",
            placeholder: zh ? "没听清，试试下面推荐或直接输入…" : "Didn't catch that — pick a suggestion or type…",
          });
        }
        return;
      }
      streamRef.current = stream;
      openMicGraph(stream);
      maxTimerRef.current = window.setTimeout(() => { void stopAndSubmit(); }, 90_000);

      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.start(80);
      recorderRef.current = recorder;
    } catch {
      if (cancelledRef.current || stopRequestedRef.current || seq !== startSeqRef.current) return;
      emitStatus({
        phase: "fallback-text",
        placeholder: zh ? "未开启麦克风，试试下面推荐或直接输入…" : "Mic unavailable — pick a suggestion or type…",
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
        setInlineHint(zh ? "没听清，可继续输入或再长按说话…" : "Didn't catch that — type or hold again…");
      } else if (stateRef.current === "holding" || stateRef.current === "locked") {
        cancelAll();
        emitStatus({
          phase: "fallback-text",
          placeholder: zh ? "没听清，试试下面推荐或直接输入…" : "Didn't catch that — pick a suggestion or type…",
        });
      }
      return;
    }
    recorderRef.current = null;
    const durationMs = Date.now() - pressedAtRef.current;
    if (isInline) {
      setInlineVoiceMode("processing");
      setInlineProcessingText(zh ? "正在识别…" : "Transcribing…");
    } else {
      emitStatus({ phase: "transcribing" });
    }
    await new Promise<void>((resolve) => {
      recorder.addEventListener("stop", () => resolve(), { once: true });
      try { recorder.stop(); } catch { resolve(); }
    });
    stopAudio();
    if (cancelledRef.current || chunksRef.current.length === 0 || durationMs < 220) {
      if (isInline) {
        setInlineVoiceMode("none");
        setInlineHint(zh ? "没听清，可继续输入或再长按说话…" : "Didn't catch that — type or hold again…");
      } else if (!cancelledRef.current) {
        emitStatus({
          phase: "fallback-text",
          placeholder: zh ? "没听清，试试下面推荐或直接输入…" : "Didn't catch that — pick a suggestion or type…",
        });
      }
      return;
    }
    try {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      const wavBase64 = await recordBlobToWavBase64(blob);
      await runVoiceAudioToCommand({ audioBase64: wavBase64, mimeType: "audio/wav", durationMs, conversationId: conversationIdRef.current }, host, emitStatus);
    } catch {
      setInlineVoiceMode("none");
      emitStatus({ phase: "fallback-text", placeholder: zh ? "没听清，试试下面推荐或直接输入…" : "Didn't catch that — pick a suggestion or type…" });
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
          dismiss();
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
      emitStatus({ phase: "fallback-text", placeholder: zh ? `输入指令，或长按 ${shortcut} 说话` : `Type a command, or hold ${shortcut}` });
      return;
    }
    void stopAndSubmit();
  };

  useEffect(() => {
    if (!open || !retriggerSeq) return;
    if (inlineVoiceRef.current === "locked" || stateRef.current === "locked") {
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
    if (!hovered && !followUpFocused && inlineVoiceMode === "none" && state === "undone") {
      clearAutoHide();
      autoHideRef.current = window.setTimeout(dismiss, 4500);
    }
    return clearAutoHide;
  }, [open, state, hovered, followUpFocused, inlineVoiceMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyUp = (e: KeyboardEvent) => {
      if (stateRef.current !== "holding" && inlineVoiceRef.current !== "holding") return;
      if (matchesVoiceReleaseKey(e, shortcut)) handleHoldRelease();
    };
    const onBlur = () => {
      if (stateRef.current === "holding" || inlineVoiceRef.current === "holding") handleHoldRelease();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden" && (stateRef.current === "holding" || inlineVoiceRef.current === "holding")) handleHoldRelease();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); cancelActiveVoiceCommand(); dismiss(); return; }
      if (stateRef.current === "confirm" && e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        emitStatus({ phase: "thinking", transcript: status?.summary, conversationId: status?.conversationId });
        void runVoiceHudAction({ type: "confirm", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus);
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
      if (!e.repeat && matchVoiceShortcut(e, shortcut)) {
        if (inlineVoiceRef.current === "locked" || stateRef.current === "locked" || (stateRef.current === "holding" && Date.now() - pressedAtRef.current >= HOLD_THRESHOLD_MS)) {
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
  }, [open, shortcut, status]);

  if (!open || typeof document === "undefined") return null;

  const waveGlyph = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 10v4" /><path d="M9 6v12" /><path d="M15 8v8" /><path d="M20 11v2" /></svg>;
  const checkIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path className="df-vhud-check" d="M5 13l4 4L19 7" /></svg>;
  const sendIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></svg>;
  const closeIcon = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;
  const alertIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 8v5" /><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none" /></svg>;
  const popoutIcon = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M14 4h6v6" /><path d="M10 14L20 4" /><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" /></svg>;
  const expandIcon = expanded
    ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M4 14h6v6" /><path d="M20 10h-6V4" /><path d="M14 10l7-7" /><path d="M3 21l7-7" /></svg>
    : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6" /><path d="M9 21H3v-6" /><path d="M21 3l-7 7" /><path d="M3 21l7-7" /></svg>;
  const expandBtn = (
    <button
      type="button"
      className="df-vhud-icon"
      aria-expanded={expanded}
      aria-label={expanded ? (zh ? "收起" : "Collapse") : (zh ? "展开" : "Expand")}
      data-tooltip={expanded ? (zh ? "收起" : "Collapse") : (zh ? "展开" : "Expand")}
      onClick={toggleExpanded}
    >{expandIcon}</button>
  );
  const undoGlyph = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14L4 9l5-5" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" /></svg>;
  const locateGlyph = <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>;
  const chevronGlyph = <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>;

  const formatReceiptMeta = (item: AgentAppliedAction) => {
    if (item.detail === "allDay") return [item.date, zh ? "全天" : "All day"].filter(Boolean).join(" ");
    const timeMeta = [item.date, item.start && item.end ? `${item.start}–${item.end}` : item.start].filter(Boolean).join(" ");
    return timeMeta || item.projectName || item.detail || "";
  };

  const renderReceiptRow = (item: AgentAppliedAction, runId: string | undefined, rowUndoneIds: string[]) => {
    const isUndone = Boolean(item.commandId && rowUndoneIds.includes(item.commandId));
    const isLocatable = item.entity === "task" || item.entity === "course" || item.entity === "project" || Boolean(item.date);
    const canItemUndo = Boolean(runId && item.commandId && item.entity !== "app" && item.operation !== "navigate" && item.operation !== "ui_action");
    const meta = formatReceiptMeta(item);
    return (
      <div key={item.commandId} className={`df-vhud-receipt-row${isUndone ? " is-undone" : ""}`}>
        <button
          type="button"
          className="df-vhud-receipt"
          onClick={(e) => {
            const hudRect = rectOf(hudRef.current);
            const fromRect = rectOf(e.currentTarget?.querySelector?.(".df-vhud-receipt-title") || e.currentTarget);
            const flight = { title: item.title, ...(fromRect ? { fromRect } : {}), ...(hudRect ? { hudRect } : {}) };
            void runVoiceHudAction({ type: "focus-entity", entity: item.entity, targetId: item.targetId, date: item.date, start: item.start, detail: item.detail, title: item.title, flight }, host, emitStatus);
            dismissLaunch();
          }}
        >
          <span className="df-vhud-receipt-dot" style={item.color ? { background: item.color } : undefined} />
          <span className="df-vhud-receipt-kind">{OP_LABEL[item.operation]?.[zh ? 0 : 1] || item.operation}</span>
          <span className="df-vhud-receipt-title">{item.title}</span>
          {meta && <span className="df-vhud-receipt-meta">{meta}</span>}
          {isLocatable && !isUndone && <span className="df-vhud-receipt-locate" aria-hidden="true">{locateGlyph}</span>}
        </button>
        {canItemUndo && !isUndone && (
          <button
            type="button"
            className="df-vhud-receipt-undo"
            disabled={undoBusyCmd === item.commandId}
            aria-label={zh ? "撤回此项" : "Undo item"}
            data-tooltip={zh ? "撤回此项" : "Undo item"}
            onClick={(e) => {
              e.stopPropagation();
              if (!runId || !item.commandId) return;
              setUndoBusyCmd(item.commandId);
              void runVoiceHudAction({ type: "undo", runId, commandId: item.commandId, conversationId: conversationIdRef.current }, host, emitStatus);
            }}
          >{undoGlyph}</button>
        )}
      </div>
    );
  };

  const voiceActive = state === "holding" || state === "locked" || state === "transcribing" || state === "thinking" || inlineVoiceMode !== "none";
  const displayMd = (status?.markdownReply || status?.reply || "").trim();
  const appliedList: AgentAppliedAction[] = Array.isArray(status?.applied) ? status!.applied! : [];
  const isPureReply = state === "done" && appliedList.length === 0 && Boolean(displayMd);
  const titleText = state === "undone"
    ? (zh ? "已撤回" : "Undone")
    : (isPureReply ? (zh ? "AI 回复" : "Reply") : (status?.summary || (zh ? "已完成" : "Done")));
  const primaryTarget = state === "done" && appliedList.length <= 1 ? primaryTargetFromApplied(appliedList) : undefined;
  const jumpLabel = primaryTarget ? (zh ? "定位" : "Locate") : (zh ? "在 AI 面板中打开" : "Open in AI panel");
  const showBody = (state === "done" && (appliedList.length > 0 || turnHistory.length > 0 || isPureReply || (displayMd && displayMd !== titleText)))
    || (state === "confirm" && Boolean(displayMd || status?.pending?.length))
    || (state === "clarify");
  const showExpand = state === "done" && (appliedList.length > 0 || displayMd.length > 60 || displayMd.includes("\n"));
  const canUndo = state === "done" && status?.undoable && (status.runId || status.localUndoId);

  const renderWaveBars = () => (
    <div className="df-vhud-wave">
      {Array.from({ length: 9 }, (_, idx) => (
        <i key={idx} ref={(el) => { barsRef.current[idx] = el; }} />
      ))}
    </div>
  );

  const renderInlineVoiceStrip = (fallback: React.ReactNode, flush = false) => {
    if (inlineVoiceMode === "holding") {
      return (
        <div className={`df-vhud-inline-voice${flush ? " is-flush" : ""}`}>
          <span className="df-vhud-voice-orb">{waveGlyph}</span>
          {renderWaveBars()}
          <span className="df-vhud-inline-hint">{zh ? "松开发送" : "Release"}</span>
        </div>
      );
    }
    if (inlineVoiceMode === "locked") {
      return (
        <div className={`df-vhud-inline-voice${flush ? " is-flush" : ""}`}>
          <span className="df-vhud-voice-orb">{waveGlyph}</span>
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
        <div className={`df-vhud-inline-voice${flush ? " is-flush" : ""}`}>
          <span className="df-vhud-cadence"><i /><i /><i /></span>
          <span className="df-vhud-inline-label">{inlineProcessingText || (zh ? "正在识别…" : "Transcribing…")}</span>
        </div>
      );
    }
    return fallback;
  };

  return createPortal(
    <div className={`df-vhud-stage${dark ? " is-dark" : ""}`}>
      <div
        ref={hudRef}
        className={`df-vhud${closing ? " is-closing" : ""}${launching ? " is-launching" : ""}`}
        data-state={state}
        data-expanded={expanded ? "true" : undefined}
        data-voice-active={voiceActive ? "true" : undefined}
        role="status"
        aria-live="polite"
        onMouseEnter={() => { setHovered(true); clearAutoHide(); }}
        onMouseLeave={() => setHovered(false)}
      >
        {inlineVoiceMode === "processing" && state !== "transcribing" && state !== "thinking" && (
          <div className="df-vhud-hairline is-overlay" />
        )}
        {state === "holding" && (
          <div className="df-vhud-row">
            <span className="df-vhud-voice-orb">{waveGlyph}</span>
            {renderWaveBars()}
          </div>
        )}

        {state === "locked" && (
          <div className="df-vhud-row">
            <span className="df-vhud-voice-orb">{waveGlyph}</span>
            {renderWaveBars()}
            <div className="df-vhud-actions">
              <button type="button" className="df-vhud-icon is-round" aria-label={zh ? "取消" : "Cancel"} onClick={dismiss}>{closeIcon}</button>
              <button type="button" className="df-vhud-icon is-primary" aria-label={zh ? "发送" : "Send"} onClick={() => void stopAndSubmit()}>{sendIcon}</button>
            </div>
          </div>
        )}

        {(state === "transcribing" || state === "thinking") && (
          <>
            <div className="df-vhud-hairline" />
            <div className="df-vhud-row df-vhud-thinking-row">
              <span className="df-vhud-cadence"><i /><i /><i /></span>
              <div className="df-vhud-text">
                <div className="df-vhud-title">{state === "transcribing" ? (zh ? "正在识别…" : "Transcribing…") : (zh ? "正在执行…" : "Working…")}</div>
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
                {status?.transcript && <div className="df-vhud-prompt">{status.transcript}</div>}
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
                    {undoBusy ? (zh ? "撤回中…" : "Undoing…") : (appliedList.length > 1 ? (zh ? "全部撤回" : "Undo all") : (zh ? "撤回" : "Undo"))}
                  </button>
                )}
                {showExpand && expandBtn}
                {primaryTarget ? (
                  <button
                    type="button"
                    className="df-vhud-pill is-ghost"
                    aria-label={zh ? "跳到对应位置" : "Jump to item"}
                    data-tooltip={zh ? "跳到对应位置" : "Jump to item"}
                    onClick={() => {
                      const hudRect = rectOf(hudRef.current);
                      const fromRect = rectOf(hudRef.current?.querySelector(".df-vhud-receipt-title") || hudRef.current?.querySelector(".df-vhud-title"));
                      const flight = { title: primaryTarget.title, ...(fromRect ? { fromRect } : {}), ...(hudRect ? { hudRect } : {}) };
                      void runVoiceHudAction({ type: "open-app", conversationId: conversationIdRef.current, target: primaryTarget, flight }, host, emitStatus);
                      dismissLaunch();
                    }}
                  >{jumpLabel}</button>
                ) : (
                  <button
                    type="button"
                    className="df-vhud-icon"
                    aria-label={jumpLabel}
                    data-tooltip={jumpLabel}
                    onClick={() => {
                      void runVoiceHudAction({ type: "open-app", conversationId: conversationIdRef.current }, host, emitStatus);
                      dismiss();
                    }}
                  >{popoutIcon}</button>
                )}
                <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={dismiss}>{closeIcon}</button>
              </div>
            </div>
            {state === "done" && showBody && (
              <div className="df-vhud-card-body">
                {turnHistory.length > 0 && (
                  <div className="df-vhud-prev-turns">
                    <button
                      type="button"
                      className="df-vhud-prev-turns-toggle"
                      onClick={() => {
                        prevHeightRef.current = hudRef.current?.getBoundingClientRect?.().height || 0;
                        setHistoryExpanded((v) => !v);
                      }}
                    >
                      <span>{turnHistory.length === 1 ? `${zh ? "上一轮" : "Previous"} · ${turnHistory[0].summary}` : (zh ? `前 ${turnHistory.length} 轮记录` : `${turnHistory.length} earlier turns`)}</span>
                      <span style={{ display: "inline-flex", transform: `rotate(${historyExpanded ? 180 : 0}deg)`, transition: "transform 160ms ease" }}>{chevronGlyph}</span>
                    </button>
                    {historyExpanded && (
                      <div className="df-vhud-prev-turns-list">
                        {turnHistory.map((turn, ti) => (
                          <div key={ti} className="df-vhud-prev-turn-block">
                            <div className="df-vhud-prev-turn-meta">{turn.summary}{turn.transcript ? ` · ${turn.transcript}` : ""}</div>
                            {turn.applied.slice(0, 6).map((item) => renderReceiptRow(item, turn.runId, turn.undoneIds))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {appliedList.length > 0 && (
                  <div className="df-vhud-receipts">
                    {appliedList.slice(0, 8).map((item) => renderReceiptRow(item, status?.runId, undoneIds))}
                  </div>
                )}
                {(isPureReply || (displayMd && displayMd !== titleText)) && (
                  <div className="df-vhud-md">
                    <Suspense fallback={<div>{status?.reply || displayMd}</div>}>
                      <AiMarkdown>{displayMd}</AiMarkdown>
                    </Suspense>
                  </div>
                )}
              </div>
            )}
            {renderInlineVoiceStrip(
              <form
                className="df-vhud-followup"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitCommand(followUp, { conversationId: conversationIdRef.current });
                }}
              >
                <button type="button" className="df-vhud-icon" aria-label={zh ? "继续说" : "Voice follow-up"} data-tooltip={zh ? `语音追问（或长按 ${shortcut}）` : `Speak follow-up (or hold ${shortcut})`} onClick={() => void startInlineRecording("locked")}>{waveGlyph}</button>
                <input
                  ref={followUpRef}
                  value={followUp}
                  onFocus={() => { setFollowUpFocused(true); clearAutoHide(); }}
                  onBlur={() => setFollowUpFocused(false)}
                  onChange={(e) => setFollowUp(e.target.value)}
                  placeholder={inlineHint || (zh ? `长按 ${shortcut} 继续说` : `Hold ${shortcut} to continue`)}
                />
                <button type="submit" className="df-vhud-icon is-primary" disabled={!followUp.trim()} aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
              </form>
            )}
          </>
        )}

        {state === "confirm" && (
          <>
            <div className="df-vhud-card-head">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text"><div className="df-vhud-title is-wrap">{status?.summary || (zh ? "确认操作" : "Confirm")}</div></div>
              <div className="df-vhud-actions">
                {expandBtn}
                <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={() => { void runVoiceHudAction({ type: "reject", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus); dismiss(); }}>{closeIcon}</button>
              </div>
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
              <button type="button" className="df-vhud-pill is-ghost" onClick={() => { void runVoiceHudAction({ type: "reject", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus); dismiss(); }}>{zh ? "取消" : "Cancel"}</button>
              <button type="button" className="df-vhud-pill is-primary" onClick={() => { emitStatus({ phase: "thinking", transcript: status?.summary, conversationId: status?.conversationId }); void runVoiceHudAction({ type: "confirm", runId: status?.runId, conversationId: status?.conversationId }, host, emitStatus); }}>{zh ? "确认执行" : "Apply"}</button>
            </div>
          </>
        )}

        {state === "clarify" && status?.clarifications?.[0] && (
          <>
            <div className="df-vhud-card-head">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text"><div className="df-vhud-title is-wrap">{status.clarifications[0].question}</div></div>
              <div className="df-vhud-actions">
                {expandBtn}
                <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={dismiss}>{closeIcon}</button>
              </div>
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
                {status.clarifications[0].options.slice(0, 3).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className="df-vhud-chip"
                    onClick={() => {
                      setInlineVoiceMode("processing");
                      setInlineProcessingText(`${zh ? "正在执行：" : "Running: "}${opt}`);
                      clearAutoHide();
                      void runVoiceHudAction({ type: "clarify", text: `${status.clarifications![0].question}\n${opt}`, conversationId: status?.conversationId }, host, emitStatus);
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
            {renderInlineVoiceStrip(
              <form
                className="df-vhud-followup"
                onSubmit={(e) => {
                  e.preventDefault();
                  const ans = followUp.trim();
                  if (!ans) return;
                  setFollowUp("");
                  setInlineVoiceMode("processing");
                  setInlineProcessingText(`${zh ? "正在执行：" : "Running: "}${ans}`);
                  clearAutoHide();
                  void runVoiceHudAction({ type: "clarify", text: `${status.clarifications![0].question}\n${ans}`, conversationId: status?.conversationId }, host, emitStatus);
                }}
              >
                <button type="button" className="df-vhud-icon" aria-label={zh ? "继续说" : "Voice follow-up"} onClick={() => void startInlineRecording("locked")}>{waveGlyph}</button>
                <input ref={followUpRef} value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder={inlineHint || (zh ? "输入补充或长按说话…" : "Type answer or hold to speak…")} />
                <button type="submit" className="df-vhud-icon is-primary" disabled={!followUp.trim()} aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
              </form>
            )}
          </>
        )}

        {state === "fallback-text" && (
          <>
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
                <button type="button" className="df-vhud-icon is-round" aria-label={zh ? "语音输入" : "Speak"} data-tooltip={zh ? "语音输入" : "Speak"} onClick={() => void startInlineRecording("locked")}>{waveGlyph}</button>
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
                  placeholder={inlineHint || status?.placeholder || (zh ? `输入指令，或长按 ${shortcut} 说话` : `Type a command, or hold ${shortcut}`)}
                />
                <button type="submit" className="df-vhud-icon is-primary" disabled={!draft.trim() && !suggestions[activeIndex]} aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
              </form>,
              true
            )}
            {inlineVoiceMode === "none" && suggestions.length > 0 && (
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
                    <span className="df-vhud-suggestion-main">
                      <strong>{item.title}</strong>
                      {item.subtitle && <small>{item.subtitle}</small>}
                    </span>
                    {item.badge && <span className="df-vhud-suggestion-tag">{item.badge}</span>}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {state === "error" && (
          <>
            <div className="df-vhud-card-head is-compact">
              <span className="df-vhud-badge is-coral">{alertIcon}</span>
              <div className="df-vhud-text">
                <div className="df-vhud-title is-wrap">{status?.error || (zh ? "执行失败" : "Failed")}</div>
                {status?.transcript && <div className="df-vhud-prompt">{status.transcript}</div>}
              </div>
              <div className="df-vhud-actions">
                {expandBtn}
                <button type="button" className="df-vhud-icon" aria-label={zh ? "关闭" : "Close"} onClick={dismiss}>{closeIcon}</button>
              </div>
            </div>
            {(status?.transcript || shouldOfferAiSettings(status?.errorCode, status?.error)) && (
              <div className="df-vhud-error-actions">
                {status?.transcript && (
                  <button type="button" className="df-vhud-pill is-primary" onClick={() => submitCommand(status.transcript!, { conversationId: conversationIdRef.current })}>
                    {zh ? "重试" : "Retry"}
                  </button>
                )}
                {shouldOfferAiSettings(status?.errorCode, status?.error) && (
                  <button
                    type="button"
                    className="df-vhud-pill"
                    onClick={() => {
                      void runVoiceHudAction({ type: "open-settings", category: "plugins", anchor: "ai-provider" }, host, emitStatus);
                      dismiss();
                    }}
                  >
                    {zh ? "AI 设置" : "AI settings"}
                  </button>
                )}
              </div>
            )}
            {renderInlineVoiceStrip(
              <form
                className="df-vhud-followup"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitCommand(followUp, { conversationId: conversationIdRef.current });
                }}
              >
                <button type="button" className="df-vhud-icon" aria-label={zh ? "继续说" : "Voice follow-up"} onClick={() => void startInlineRecording("locked")}>{waveGlyph}</button>
                <input ref={followUpRef} value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder={inlineHint || (zh ? "换个说法再试一次…" : "Rephrase and try again…")} />
                <button type="submit" className="df-vhud-icon is-primary" disabled={!followUp.trim()} aria-label={zh ? "发送" : "Send"}>{sendIcon}</button>
              </form>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
