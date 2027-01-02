export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const length = Math.max(left.length, right.length);
  let mismatch = left.length ^ right.length;
  for (let i = 0; i < length; i += 1) {
    mismatch |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return mismatch === 0;
}

export function quotaWeek(now = new Date()) {
  const local = new Date(now.getTime() + 8 * 3600000);
  local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  const weekStart = local.toISOString().slice(0, 10);
  local.setUTCDate(local.getUTCDate() + 7);
  return { weekStart, resetAt: local.toISOString().slice(0, 10) + "T00:00:00+08:00" };
}

type Usage = { used: number; remaining: number; allowed: boolean; limit?: number };
export async function authorizeAi(mode: string, localKey: string, limit: number,
  authenticate: () => Promise<string | undefined>,
  read: (rpc: string, args: { p_user_id: string; p_week_start: string; p_limit: number }) => Promise<Usage>) {
  if (localKey) return { quota: { source: "byok" } };
  const user = await authenticate();
  if (!user) return { status: 401, error: { code: "AI_AUTH", retryable: false,
    message: `请先登录账号以使用免费 Navo AI（每周 ${limit} 次对话），或前往设置配置自己的 API Key` } };
  const { weekStart, resetAt } = quotaWeek();
  const charge = mode === "chat" || mode === "agent" || mode === "voice_agent";
  const usage = await read(charge ? "consume_ai_managed_chat_quota" : "get_ai_managed_chat_quota",
    { p_user_id: user, p_week_start: weekStart, p_limit: limit });
  const effectiveLimit = typeof usage.limit === "number" && Number.isFinite(usage.limit) ? usage.limit : limit;
  const quota = { source: "managed", used: usage.used, limit: effectiveLimit, remaining: usage.remaining, resetAt };
  if (charge && !usage.allowed) return { status: 429, quota, error: { code: "AI_QUOTA_EXCEEDED", retryable: false,
    message: `本周免费对话次数已用完（${usage.used}/${effectiveLimit}），将在下周一 00:00 重置。你可以配置自己的 API Key，或通过 MCP 连接 ChatGPT、Claude 等外部 AI 继续使用。` } };
  return { quota };
}
