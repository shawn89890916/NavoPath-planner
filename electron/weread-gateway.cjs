const GATEWAY = "https://i.weread.qq.com/api/agent/gateway";
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 12_000;

const isWeReadBookId = id => typeof id === "string" && id.length > 0 && id.length <= 160;
const invalid = code => ({ ok: false, code });

function requestBody(api, version, params) {
  if (typeof version !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)) return null;
  if (params === null || typeof params !== "object") return null;
  const body = { api_name: api, skill_version: version };
  switch (api) {
    case "/shelf/sync":
      return body;
    case "/book/getprogress":
      return isWeReadBookId(params.bookId) ? { ...body, bookId: params.bookId } : null;
    case "/readdata/detail":
      return ["weekly", "monthly", "annually", "overall"].includes(params.mode) &&
        Number.isSafeInteger(params.baseTime) && params.baseTime >= 0
        ? { ...body, mode: params.mode, baseTime: params.baseTime }
        : null;
    default:
      return null;
  }
}

async function readJson(response) {
  if (Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES) {
    void response.body.cancel().catch(() => {});
    return invalid("response");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        return invalid("response");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
    return data !== null && typeof data === "object" && !Array.isArray(data)
      ? { ok: true, data }
      : invalid("response");
  } catch {
    return invalid("response");
  }
}

// The caller obtains the key from host-owned storage. Only this module sends it.
function createWeReadGateway(fetchImpl = fetch) {
  return async function request(key, api, version, params = {}) {
    const body = requestBody(api, version, params);
    if (!body) return invalid("format");
    try {
      const response = await fetchImpl(GATEWAY, {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) return invalid("auth");
      if (response.status === 429) return invalid("rate-limit");
      if (!response.ok || !response.body) return invalid("network");
      return await readJson(response);
    } catch {
      return invalid("network");
    }
  };
}

module.exports = { createWeReadGateway, isWeReadBookId };
