import { callAiAssistant, decideAgentRun, type AiClarification } from "./aiAssistantApi";
import type { AgentCommand, AgentRunState, Language, PlannerData, Settings } from "./types";
import { readLocalAiProviderConfig } from "./aiProviderConfig";

export type VoiceHudStatusPayload = {
  phase: "transcribing" | "thinking" | "done" | "confirm" | "clarify" | "undone" | "fallback-text" | "error";
  transcript?: string;
  summary?: string;
  runId?: string;
  undoable?: boolean;
  clarifications?: AiClarification[];
  pending?: AgentCommand[];
  error?: string;
  placeholder?: string;
};

export type VoiceHudHost = {
  lang: Language;
  isCloud: () => boolean;
  getData: () => PlannerData | null;
  getSettings: () => Settings | null;
  refreshRemote: () => Promise<void>;
  applyClientActions: (agent?: AgentRunState) => void;
  openAiPanel: () => void;
  sendFallbackText: (text: string) => Promise<void>;
};

export function summarizeVoiceResult(lang: Language, reply: string, applied?: Array<{ title: string; operation: string }>): string {
  const zh = lang === "zh";
  if (applied && applied.length > 0) {
    if (applied.length === 1) {
      const item = applied[0];
      const opLabel = item.operation === "create"
        ? (zh ? "已记录" : "Added")
        : item.operation === "complete"
          ? (zh ? "已完成" : "Completed")
          : item.operation === "unschedule"
            ? (zh ? "已取消排程" : "Unscheduled")
            : item.operation === "schedule"
              ? (zh ? "已排程" : "Scheduled")
              : item.operation === "delete"
                ? (zh ? "已删除" : "Deleted")
                : (zh ? "已更新" : "Updated");
      return `${opLabel} · ${item.title}`;
    }
    return zh ? `已执行 ${applied.length} 项操作` : `Applied ${applied.length} actions`;
  }
  const clean = reply
    .replace(/[#>*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return zh ? "已完成" : "Done";
  return clean.length > 52 ? `${clean.slice(0, 52)}…` : clean;
}

export async function runVoiceAudioToCommand(
  params: { audioBase64: string; mimeType: string; durationMs?: number },
  host: VoiceHudHost,
  emit: (status: VoiceHudStatusPayload) => void,
): Promise<VoiceHudStatusPayload> {
  const zh = host.lang === "zh";
  emit({ phase: "transcribing" });
  const trans = await callAiAssistant({
    mode: "transcribe",
    audioBase64: params.audioBase64,
    mimeType: params.mimeType,
    lang: host.lang,
    context: { language: host.lang },
    timeoutMs: 25_000,
  });
  if (!trans.ok || !trans.transcript?.trim()) {
    const fallback: VoiceHudStatusPayload = trans.error?.code === "STT_NOT_CONFIGURED"
      ? {
          phase: "fallback-text",
          placeholder: zh ? "暂未开启云端语音识别，直接输入…" : "Cloud STT not configured — type here…",
        }
      : {
          phase: "error",
          error: trans.error?.message || (zh ? "没听清，再说一次或改用文字" : "Could not transcribe — try again or type"),
        };
    emit(fallback);
    return fallback;
  }
  const transcript = trans.transcript.trim();
  return runVoiceTextCommand(transcript, host, emit);
}

export async function runVoiceTextCommand(
  text: string,
  host: VoiceHudHost,
  emit: (status: VoiceHudStatusPayload) => void,
): Promise<VoiceHudStatusPayload> {
  const zh = host.lang === "zh";
  const clean = text.trim();
  if (!clean) {
    const empty: VoiceHudStatusPayload = { phase: "error", error: zh ? "未检测到指令" : "Empty command" };
    emit(empty);
    return empty;
  }
  emit({ phase: "thinking", transcript: clean });

  const cloud = host.isCloud();
  const data = host.getData();
  const settings = host.getSettings();
  const localCfg = readLocalAiProviderConfig();
  const result = await callAiAssistant({
    mode: cloud ? "agent" : "chat",
    model: localCfg.model,
    reasoningMode: settings?.reasoningMode || "instant",
    message: clean,
    lang: host.lang,
    conversationId: data?.activeAiConversationId,
    context: { language: host.lang },
    timeoutMs: 60_000,
  });

  if (!result.ok) {
    const failed: VoiceHudStatusPayload = {
      phase: "error",
      transcript: clean,
      error: result.error.message || (zh ? "执行失败" : "Request failed"),
    };
    emit(failed);
    return failed;
  }

  if (result.agent?.applied?.length) {
    await host.refreshRemote().catch(() => undefined);
    host.applyClientActions(result.agent);
  }

  if (result.clarifications && result.clarifications.length > 0) {
    const clarify: VoiceHudStatusPayload = {
      phase: "clarify",
      transcript: clean,
      summary: result.clarifications[0].question,
      clarifications: result.clarifications,
    };
    emit(clarify);
    return clarify;
  }

  if (result.agent?.pending?.length) {
    const confirm: VoiceHudStatusPayload = {
      phase: "confirm",
      transcript: clean,
      runId: result.agent.runId,
      pending: result.agent.pending,
      summary: zh ? `待确认 ${result.agent.pending.length} 项操作` : `Confirm ${result.agent.pending.length} action(s)`,
    };
    emit(confirm);
    return confirm;
  }

  const done: VoiceHudStatusPayload = {
    phase: "done",
    transcript: clean,
    summary: summarizeVoiceResult(host.lang, result.reply, result.agent?.applied),
    runId: result.agent?.runId,
    undoable: Boolean(result.agent?.runId && result.agent.applied?.length),
  };
  emit(done);
  return done;
}

export async function runVoiceHudAction(
  payload: { type: string; runId?: string; text?: string },
  host: VoiceHudHost,
  emit: (status: VoiceHudStatusPayload) => void,
): Promise<void> {
  const zh = host.lang === "zh";
  if (payload.type === "open-app") {
    host.openAiPanel();
    return;
  }
  if (payload.type === "clarify" && payload.text) {
    await runVoiceTextCommand(payload.text, host, emit);
    return;
  }
  if (!payload.runId) return;
  if (payload.type === "undo") {
    const res = await decideAgentRun("agent_undo", payload.runId);
    if (res.ok) {
      await host.refreshRemote().catch(() => undefined);
      emit({ phase: "undone", summary: zh ? "已撤回" : "Undone" });
    } else {
      emit({ phase: "error", error: res.error.message });
    }
    return;
  }
  if (payload.type === "confirm") {
    const res = await decideAgentRun("agent_confirm", payload.runId);
    if (res.ok) {
      await host.refreshRemote().catch(() => undefined);
      host.applyClientActions(res.agent);
      emit({
        phase: "done",
        runId: payload.runId,
        undoable: true,
        summary: summarizeVoiceResult(host.lang, res.reply, res.agent?.applied),
      });
    } else {
      emit({ phase: "error", error: res.error.message });
    }
    return;
  }
  if (payload.type === "reject") {
    await decideAgentRun("agent_reject", payload.runId).catch(() => undefined);
  }
}

export function encodeBufferToWavBase64(audioBuffer: AudioBuffer): string {
  const targetRate = 16000;
  const source = audioBuffer.getChannelData(0);
  const ratio = audioBuffer.sampleRate / targetRate;
  const outLength = Math.max(1, Math.floor(source.length / ratio));
  const wav = new ArrayBuffer(44 + outLength * 2);
  const view = new DataView(wav);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + outLength * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, outLength * 2, true);
  for (let i = 0; i < outLength; i += 1) {
    const idx = Math.min(source.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, source[idx]));
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  const bytes = new Uint8Array(wav);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export async function recordBlobToWavBase64(blob: Blob): Promise<string> {
  const ctx = new AudioContext();
  try {
    const buf = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf.slice(0));
    return encodeBufferToWavBase64(decoded);
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export function attachElectronVoiceHud(host: VoiceHudHost): () => void {
  const api = window.desktopApi?.voiceHud;
  if (!api) return () => {};
  const emit = (status: VoiceHudStatusPayload) => api.sendStatus(status);
  const offAudio = api.onAudioCommand((payload) => { void runVoiceAudioToCommand(payload, host, emit); });
  const offText = api.onTextCommand((payload) => { void runVoiceTextCommand(payload.text, host, emit); });
  const offAction = api.onAction((payload) => { void runVoiceHudAction(payload, host, emit); });
  return () => {
    offAudio();
    offText();
    offAction();
  };
}
