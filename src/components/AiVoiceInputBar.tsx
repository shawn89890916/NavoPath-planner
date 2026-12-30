import { useEffect, useRef, useState } from "react";
import type { Language } from "../types";
import { callAiAssistant } from "../aiAssistantApi";
import { recordBlobToWavBase64 } from "../voiceHudBridge";
import { UiCheckIcon, UiCloseIcon } from "./UiIcons";

const MAX_RECORD_SECONDS = 90;
const BAR_WEIGHTS = [0.55, 0.72, 0.88, 1, 1.08, 1.08, 1, 0.88, 0.72, 0.55];

function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export default function AiVoiceInputBar({
  lang,
  onTranscript,
  onCancel,
  onError,
}: {
  lang: Language;
  onTranscript: (text: string) => void;
  onCancel: () => void;
  onError: (message: string) => void;
}) {
  const zh = lang === "zh";
  const [phase, setPhase] = useState<"recording" | "transcribing">("recording");
  const [elapsedSec, setElapsedSec] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const barsRef = useRef<Array<HTMLElement | null>>([]);
  const smoothedRef = useRef<number[]>(new Array(10).fill(0.18));
  const rafRef = useRef(0);
  const timerRef = useRef(0);
  const startedAtRef = useRef(0);
  const cancelledRef = useRef(false);
  const finishingRef = useRef(false);
  const onTranscriptRef = useRef(onTranscript);
  const onCancelRef = useRef(onCancel);
  const onErrorRef = useRef(onError);
  onTranscriptRef.current = onTranscript;
  onCancelRef.current = onCancel;
  onErrorRef.current = onError;

  const stopAudioGraph = () => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; }
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = 0; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((track) => track.stop()); streamRef.current = null; }
    if (ctxRef.current) { void ctxRef.current.close().catch(() => undefined); ctxRef.current = null; analyserRef.current = null; }
  };

  const abortRecording = () => {
    cancelledRef.current = true;
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch { /* noop */ }
    }
    chunksRef.current = [];
    stopAudioGraph();
  };

  const animateWave = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    for (let i = 0; i < 10; i += 1) {
      const sample = (data[i * 2 + 1] || 0) / 255;
      const target = Math.max(0.18, Math.min(1, sample * 1.45 * BAR_WEIGHTS[i]!));
      smoothedRef.current[i] += (target - smoothedRef.current[i]!) * 0.34;
      const bar = barsRef.current[i];
      if (bar) bar.style.height = `${Math.round(5 + smoothedRef.current[i]! * 17)}px`;
    }
    rafRef.current = requestAnimationFrame(animateWave);
  };

  const finishAndTranscribe = async () => {
    if (finishingRef.current || cancelledRef.current) return;
    const rec = recorderRef.current;
    if (!rec) {
      abortRecording();
      onCancelRef.current();
      return;
    }
    finishingRef.current = true;
    recorderRef.current = null;
    const durationMs = Date.now() - startedAtRef.current;
    setPhase("transcribing");
    await new Promise<void>((resolve) => {
      rec.addEventListener("stop", () => resolve(), { once: true });
      try { rec.stop(); } catch { resolve(); }
    });
    stopAudioGraph();
    if (cancelledRef.current) return;
    if (chunksRef.current.length === 0 || durationMs < 220) {
      onErrorRef.current(zh ? "录音时间太短，再试一次" : "Recording too short, try again");
      return;
    }
    try {
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
      chunksRef.current = [];
      const wavBase64 = await recordBlobToWavBase64(blob);
      if (cancelledRef.current) return;
      const result = await callAiAssistant({
        mode: "transcribe",
        audioBase64: wavBase64,
        mimeType: "audio/wav",
        lang,
        context: { language: lang },
        timeoutMs: 25_000,
      });
      if (cancelledRef.current) return;
      if (!result.ok || !result.transcript?.trim()) {
        if (!result.ok && result.error?.code === "STT_NOT_CONFIGURED") {
          onErrorRef.current(zh ? "云端语音转写暂未配置" : "Cloud voice transcription is not configured");
        } else {
          onErrorRef.current(result.ok ? (zh ? "没听清，再试一次" : "Could not transcribe, try again") : (result.error?.message || (zh ? "没听清，再试一次" : "Could not transcribe, try again")));
        }
        return;
      }
      onTranscriptRef.current(result.transcript.trim());
    } catch {
      if (!cancelledRef.current) {
        onErrorRef.current(zh ? "音频处理失败，再试一次" : "Audio processing failed, try again");
      }
    }
  };

  useEffect(() => {
    cancelledRef.current = false;
    finishingRef.current = false;
    chunksRef.current = [];
    startedAtRef.current = Date.now();
    setElapsedSec(0);
    setPhase("recording");

    const start = async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        onErrorRef.current(zh ? "当前环境不支持录音" : "Voice recording is unavailable here");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelledRef.current) {
          stream.getTracks().forEach((track) => track.stop());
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
        } catch {
          // Visualization is optional when AudioContext is restricted.
        }
        timerRef.current = window.setInterval(() => {
          const next = (Date.now() - startedAtRef.current) / 1000;
          if (next >= MAX_RECORD_SECONDS) {
            void finishAndTranscribe();
            return;
          }
          setElapsedSec(next);
        }, 250);
        const rec = new MediaRecorder(stream);
        rec.ondataavailable = (event) => { if (event.data.size > 0) chunksRef.current.push(event.data); };
        rec.start(80);
        recorderRef.current = rec;
      } catch {
        if (!cancelledRef.current) {
          onErrorRef.current(zh ? "未开启麦克风权限" : "Microphone permission unavailable");
        }
      }
    };

    void start();
    return abortRecording;
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        abortRecording();
        onCancelRef.current();
        return;
      }
      if (event.key === "Enter" && phase === "recording" && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        void finishAndTranscribe();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [phase]);

  return (
    <div className={`df-ai-voice-bar${phase === "transcribing" ? " is-transcribing" : ""}`} role="status" aria-live="polite">
      <span className={`df-ai-voice-dot${phase === "transcribing" ? " is-working" : ""}`} aria-hidden="true" />
      {phase === "recording" ? (
        <>
          <div className="df-ai-voice-wave" aria-hidden="true">
            {BAR_WEIGHTS.map((_, index) => (
              <i key={index} ref={(el) => { barsRef.current[index] = el; }} />
            ))}
          </div>
          <span className="df-ai-voice-elapsed">{formatElapsed(elapsedSec)}</span>
        </>
      ) : (
        <span className="df-ai-voice-label">{zh ? "正在识别…" : "Transcribing…"}</span>
      )}
      <div className="df-ai-voice-actions">
        <button
          type="button"
          className="df-ai-voice-btn"
          aria-label={zh ? "取消语音输入" : "Cancel voice input"}
          title={zh ? "取消 (Esc)" : "Cancel (Esc)"}
          onClick={() => { abortRecording(); onCancel(); }}
        >
          <UiCloseIcon size={14} />
        </button>
        {phase === "recording" && (
          <button
            type="button"
            className="df-ai-voice-btn is-confirm"
            aria-label={zh ? "完成并转写" : "Finish and transcribe"}
            title={zh ? "完成并转写 (Enter)" : "Finish and transcribe (Enter)"}
            onClick={() => void finishAndTranscribe()}
          >
            <UiCheckIcon size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
