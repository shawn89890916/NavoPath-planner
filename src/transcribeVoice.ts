export async function transcribeVoice(
  endpoint: string,
  token: string,
  req: { context?: { language?: string; vocabulary?: string[] }; audioBase64?: string },
  signal?: AbortSignal,
) {
  const lang = req.context?.language === "en" ? "en" : "zh";
  // The connection gateway only serves integrations. Use the same STT Worker as ai-assistant.
  const origin = new URL(endpoint).origin;
  const host = origin === "https://connect.navopath.com" ? "https://navopath-mcp.shawn89890916.workers.dev" : origin;
  const vocab = Array.isArray(req.context?.vocabulary)
    ? [...new Set(req.context.vocabulary.map((v) => String(v || "").trim().replace(/\s+/g, " ")).filter((v) => v.length >= 2 && v.length <= 24))].slice(0, 24)
    : [];
  const basePrompt = lang === "en"
    ? "NavoPath: schedule, timeline, planning, timetable, check-in, timer."
    : "NavoPath：排程、时间轴、规划页、课表、打卡、计时、子任务。";
  const prompt = (vocab.length ? `${basePrompt}${lang === "en" ? " Tasks/terms: " : " 任务与项目："}${vocab.join(lang === "en" ? ", " : "、")}` : basePrompt).slice(0, 400);
  const res = await fetch(`${host}/api/transcribe`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      audioBase64: req.audioBase64,
      language: lang,
      prompt,
    }),
    signal,
  });
  if (res.ok) {
    const p = await res.json() as { text?: string };
    if (p.text?.trim()) return { ok: true, reply: "", actions: [], transcript: p.text.trim(), provider: "cloudflare-workers-ai-direct" };
  }
}
