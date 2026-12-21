if (location.origin !== "https://mcp-beta.navopath.com") {
  throw new Error("Invalid authorization origin");
}

const SUPABASE_URL = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
const SUPABASE_KEY = "sb_publishable_DnuiXiQgN4wL1UnkZHo22Q_leznkhKr";
const ALLOWED_PARAMS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "scope",
  "resource",
  "state",
  "code_challenge",
  "code_challenge_method",
];
const DISALLOWED_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "blob:", "file:"]);

const isManage = location.pathname === "/app/mcp/manage";
const byId = (id) => document.getElementById(id);
const loginForm = byId("login");
const statusEl = byId("status");
const actionsEl = byId("actions");
const allowBtn = byId("allow");
const denyBtn = byId("deny");
const purposeEl = byId("purpose");

if (location.hash) {
  history.replaceState(null, "", location.pathname + location.search);
}

if (isManage) {
  purposeEl.textContent = "登录后可撤销当前账号的所有 MCP 应用授权。";
}

const authUrl = new URL("/mcp-connect/authorize", location.origin);
for (const [key, value] of new URLSearchParams(location.search)) {
  if (ALLOWED_PARAMS.includes(key)) authUrl.searchParams.append(key, value);
}

let accessToken = "";
let consentHandle = "";
let expectedRedirectPrefix = "";
let displayClient = "MCP 应用";

async function apiFetch(url, options = {}) {
  if (!accessToken) throw new Error("Not signed in");
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + accessToken);
  const response = await fetch(url, {
    ...options,
    headers,
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) {
    throw new Error(await response.text().catch(() => ""));
  }
  return response;
}

async function signIn(email, password) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ email, password }),
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("Sign in failed");
  const payload = await response.json();
  if (!payload || typeof payload.access_token !== "string" || !payload.access_token) {
    throw new Error("Missing session token");
  }
  accessToken = payload.access_token;
}

function isSafeRedirect(href, expectedPrefix) {
  if (typeof href !== "string" || !href || !expectedPrefix) return false;
  let target;
  let expected;
  try {
    target = new URL(href);
    expected = new URL(expectedPrefix);
  } catch {
    return false;
  }
  if (DISALLOWED_SCHEMES.has(target.protocol)) return false;
  if (target.protocol !== expected.protocol) return false;
  if (target.username || target.password) return false;
  if (target.protocol === "https:" || target.protocol === "http:") {
    return target.origin === expected.origin && target.pathname === expected.pathname;
  }
  return target.host === expected.host && target.pathname === expected.pathname;
}

async function loadAfterLogin() {
  if (isManage) {
    const info = await (await apiFetch(new URL("/mcp-connect/status", location.origin))).json();
    const count = Array.isArray(info.clients) ? info.clients.length : info.authorized ? 1 : 0;
    loginForm.hidden = true;
    denyBtn.hidden = true;
    if (count > 0) {
      const names = Array.isArray(info.clients) && info.clients.length
        ? info.clients.map((item) => item.name || item.clientId).join("、")
        : "已授权应用";
      purposeEl.textContent = `当前已授权：${names}。撤销后，所有应用需重新授权才能连接。`;
      allowBtn.textContent = "撤销当前账号的所有 MCP 授权";
      actionsEl.hidden = false;
    } else {
      purposeEl.textContent = "当前账号没有活跃的 MCP 应用授权。";
      actionsEl.hidden = true;
    }
    return;
  }

  const details = await (await apiFetch(authUrl)).json();
  if (!details || typeof details.handle !== "string" || !details.handle || typeof details.redirectPrefix !== "string") {
    throw new Error("Invalid authorization details");
  }
  consentHandle = details.handle;
  expectedRedirectPrefix = details.redirectPrefix;
  displayClient = typeof details.client === "string" && details.client.trim() ? details.client.trim() : "MCP 应用";
  const callbackDisplay = typeof details.callbackDisplay === "string" && details.callbackDisplay
    ? details.callbackDisplay
    : details.callbackHost || expectedRedirectPrefix;

  loginForm.hidden = true;
  denyBtn.hidden = false;
  purposeEl.textContent = `允许「${displayClient}」读取和修改你自己的 NavoPath 任务与日程（支持新建、修改、改期与删除）。完成后返回 ${callbackDisplay}。`;
  allowBtn.textContent = "允许读写任务与日程";
  actionsEl.hidden = false;
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(loginForm);
  const submitBtn = loginForm.querySelector("button");
  submitBtn.disabled = true;
  statusEl.textContent = "正在验证账号…";
  try {
    await signIn(String(data.get("email") || ""), String(data.get("password") || ""));
    loginForm.reset();
    await loadAfterLogin();
    statusEl.textContent = "";
  } catch {
    loginForm.reset();
    statusEl.textContent = "登录或验证未完成。请检查账号密码，或返回应用重新发起连接。";
  } finally {
    submitBtn.disabled = false;
  }
});

async function submitDecision(decision) {
  allowBtn.disabled = denyBtn.disabled = true;
  try {
    if (isManage) {
      await apiFetch(new URL("/mcp-connect/disconnect", location.origin), { method: "POST" });
      actionsEl.hidden = true;
      statusEl.textContent = "当前账号的所有 MCP 授权已撤销。";
      return;
    }
    const result = await (await apiFetch(authUrl, {
      method: "POST",
      body: new URLSearchParams({ handle: consentHandle, decision }),
    })).json();
    if (!isSafeRedirect(result.redirect, expectedRedirectPrefix)) {
      throw new Error("Blocked redirect target");
    }
    location.assign(result.redirect);
  } catch {
    statusEl.textContent = isManage
      ? "未能撤销授权，请刷新页面重试。"
      : "连接未完成，请返回应用重新发起连接。";
    allowBtn.disabled = denyBtn.disabled = false;
  }
}

allowBtn.addEventListener("click", () => { void submitDecision("allow"); });
denyBtn.addEventListener("click", () => { void submitDecision("deny"); });

if (isManage || location.pathname === "/app/mcp/consent" || location.pathname === "/app/mcp/consent/") {
  loginForm.hidden = false;
} else {
  statusEl.textContent = "请从你的 MCP 应用重新发起连接。";
}
