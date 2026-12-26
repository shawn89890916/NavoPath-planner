import type { ReactElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import kanban from "../../public/extensions/packages/kanban.navopackage.json";
import catalog from "../../public/extensions/catalog.json";
import { AdminAuthGate } from "./AdminAuthGate";
import { callAdminAction } from "./adminApi";
import { messages } from "./i18n";
import { UsersQuotaView } from "./views/UsersQuotaView";
import ExtensionsView from "./views/ExtensionsView";
import DiagnosticsView from "./views/DiagnosticsView";
import OperationsView from "./views/OperationsView";
import DevToolsView, { svgIconDataUrl } from "./views/DevToolsView";
import { ResourceMonitor } from "./views/ResourceMonitor";
import type { Props } from "./views/shared";

const auth = vi.hoisted(() => {
  vi.stubEnv("VITE_ADMIN_SUPABASE_URL", "https://admin.example.org");
  vi.stubEnv("VITE_ADMIN_SUPABASE_ANON_KEY", "public");
  return { configured: true, signedIn: true, login: vi.fn(), logout: vi.fn() };
});
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: {
    onAuthStateChange(cb: (event: string, session: unknown) => void) {
      if (auth.configured) cb("INITIAL_SESSION", auth.signedIn ? { access_token: "session" } : null);
      return { data: { subscription: { unsubscribe() {} } } };
    },
    getSession: async () => ({ data: { session: { access_token: "session" } } }),
    signInWithPassword: auth.login, signOut: auth.logout,
  } }),
}));
vi.mock("./adminApi", async original => ({
  ...await original<typeof import("./adminApi")>(),
  get isConfigured() { return auth.configured; },
}));

const t = messages.en;
const id = "aa000000-0000-4000-8000-000000000001";
function props(role: "admin" | "reviewer" = "admin"): Props {
  return { t, revision: 0, openQueue: vi.fn(), session: {
    actor: { userId: id, email: "admin@example.org", role, source: "db" },
    env: { defaultLimit: 35, mcpEndpoint: "https://mcp.example.org/mcp", weekStart: "2026-12-14", resetAt: "" },
  } };
}
const page = (...rows: unknown[]) => ({ rows, total: rows.length });
type RequestBody = Record<string, unknown> & { action: string };
let requests: RequestBody[];
let replies: Record<string, unknown>;
let tree: ReactTestRenderer | undefined;
let password: { value: string };
let probeReceived: boolean;
const root = () => tree!.root;
const text = () => JSON.stringify(tree!.toJSON());
const calls = (action: string) => requests.filter(r => r.action === action);
const buttons = (node = root()) => node.findAllByType("button");
function button(label: string) {
  const match = buttons().find(b => b.children.includes(label));
  if (!match) throw new Error("Missing button " + label);
  return match;
}
async function render(element: ReactElement) {
  await act(async () => {
    tree = create(element, { createNodeMock: el => el.type === "input" && (el.props as { type?: string }).type === "password" ? password : null });
  });
}
async function click(label: string) {
  const target = button(label);
  expect(target.props.disabled).toBeFalsy();
  await act(async () => { target.props.onClick(); });
}
async function change(node: ReactTestInstance, value: string) {
  await act(async () => { node.props.onChange({ target: { value } }); });
}
async function submit(fields: Record<string, string> = {}, index = 0) {
  const form = root().findAllByType("form")[index];
  const reset = vi.fn();
  await act(async () => { form.props.onSubmit({ preventDefault() {}, currentTarget: { fields, reset } }); });
  return reset;
}
beforeEach(() => {
  auth.signedIn = auth.configured = true;
  auth.login.mockResolvedValue({ error: null });
  auth.logout.mockResolvedValue({ error: null });
  requests = [];
  replies = {};
  password = { value: "" };
  probeReceived = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("location", { search: "" });
  vi.stubGlobal("history", { replaceState() {} });
  vi.stubGlobal("FormData", class extends URLSearchParams {
    constructor(form: { fields: Record<string, string> }) { super(form.fields); }
  });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://raw.githubusercontent.com/")) return Response.json(replies.catalog);
    const body: RequestBody = JSON.parse(String(init.body));
    if (body.action === "devtools.probe_mcp") {
      probeReceived = !!body.bearerToken;
      return Response.json({ status: 200, ok: true, latencyMs: 21, toolNames: ["list_tasks", body.bearerToken] });
    }
    requests.push(body);
    const result = replies[body.action];
    return typeof result === "number" ? Response.json({}, { status: result }) : Response.json(result ?? { ok: true });
  });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("repairs only a missing SVG root namespace on the official Kanban icon", () => {
  const svg = kanban.files["icon.svg"].data;
  const url = svgIconDataUrl(svg);
  expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
  expect(url).not.toContain("<svg");
  const decoded = decodeURIComponent(url.split(",")[1]);
  expect(decoded).toBe(svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'));
  expect(svgIconDataUrl(decoded)).toBe(url);
  expect(svgIconDataUrl("<svg xmlns='http://www.w3.org/2000/svg'/>")).not.toContain("xmlns%3D%22");
});

const gate = <AdminAuthGate t={t} tools={null}>{session => <main>{session.actor.role}</main>}</AdminAuthGate>;
it("explains missing settings without offering a login bypass", async () => {
  auth.configured = false;
  await render(gate);
  expect(text()).toContain(t.config);
  expect(root().findAllByType("form")).toHaveLength(0);
  expect(requests).toHaveLength(0);
});
it("submits the login form", async () => {
  auth.signedIn = false;
  await render(gate);
  await submit({ email: " test@example.org ", password: "sample" });
  expect(auth.login).toHaveBeenCalledWith({ email: "test@example.org", password: "sample" });
});
it("denies a non-admin session and allows sign-out", async () => {
  replies["session.me"] = 403;
  await render(gate);
  expect(text()).toContain(t.denied);
  await click(t.logout);
  expect(auth.logout).toHaveBeenCalledOnce();
});
it("keeps verified reviewers inside the console after action-level 403, but locks on 401", async () => {
  replies["session.me"] = props("reviewer").session;
  await render(gate);
  expect(root().findByType("main").children).toContain("reviewer");
  for (const status of [403, 401]) {
    replies["ops.upsert_config"] = status;
    await act(async () => { await expect(callAdminAction("ops.upsert_config")).rejects.toMatchObject({ status }); });
    expect(text()).toContain(status === 403 ? "reviewer" : t.expired);
  }
});

it.each(["reviewer", "admin"] as const)("enforces quota controls for %s", async role => {
  const p = props(role);
  replies["users.list"] = { users: [{ user_id: id, used: 2, weekly_limit: 40, effective_limit: 40, expires_at: "invalid" }],
    total: 1, perPage: 20, page: 1 };
  await render(<UsersQuotaView t={t} actor={p.session.actor} revision={0} />);
  for (const label of [t.adjust, t.reset]) expect(!!button(label).props.disabled).toBe(role === "reviewer");
  if (role === "reviewer") return;
  await click(t.adjust);
  expect(root().findByProps({ type: "datetime-local" }).props.value).toBe("");
  await change(root().findByProps({ type: "number" }), "0");
  await submit({}, 1);
  await click(t.adjust);
  await click(t.clear);
  expect(calls("users.set_ai_quota_override").map(r => r.weeklyLimit)).toEqual([0, null]);
  await click(t.reset);
  expect(calls("users.reset_ai_usage")).toHaveLength(0);
  expect(button(t.confirmReset).props.type).toBe("submit");
  await submit({}, 1);
  expect(calls("users.reset_ai_usage")).toEqual([{ action: "users.reset_ai_usage", userId: id }]);
});

it("filters the catalog and marks live version and digest differences", async () => {
  const item = catalog.packages.find(p => p.manifest.id === "kanban")!;
  replies.catalog = { packages: [{ ...item, sha256: "a".repeat(64), manifest: { ...item.manifest, version: "8.0.0" } }] };
  await render(<ExtensionsView {...props()} />);
  await change(root().findByType("input"), "kanban");
  expect(root().findAllByType("summary")).toHaveLength(1);
  await click(t.fetchCatalog);
  expect(text()).toContain(t.version + " · SHA-256");
  await change(root().findByProps({ "aria-label": t.kind }), "theme");
  expect(text()).toContain(t.none);
});

it.each(["reviewer", "admin"] as const)("exposes exactly the allowed review transitions for %s", async role => {
  replies["extensions.list_submissions"] = page(...["pending", "approved", "rejected", "published", "archived"]
    .map(status => ({ id: status, status, name: status, kind: "plugin", manifest: {}, validation_report: {} })));
  await render(<ExtensionsView {...props(role)} />);
  await click(t.queue);
  const actions = root().findAllByType("details").map(row =>
    buttons(row).filter(b => !b.props["aria-label"]).map(b => b.children[0]));
  expect(actions).toEqual(role === "reviewer" ? [[t.approve, t.reject], [], [], [], []] :
    [[t.approve, t.reject, t.archive], [t.publish, t.reject, t.archive], [t.reopen, t.archive], [t.archive], []]);
});

it.each(["reviewer", "admin"] as const)("validates diagnostics filters and confirms writes for %s", async role => {
  const action = "diagnostics.mcp_and_cloud";
  replies[action] = { tokens: page({ id, name: "Client", user_id: id }), events: page({ id, status: "failed", user_id: id }),
    jobs: page(), runs: page(), spSync: page(), bridges: page(), calendars: page() };
  await render(<DiagnosticsView {...props(role)} />);
  await submit({ uuid: "bad" });
  expect(text()).toContain(t.invalidUuid);
  expect(calls(action)).toHaveLength(1);
  await submit({ uuid: id });
  expect(calls(action).at(-1)?.userId).toBe(id);
  for (const [label, method, key] of [[t.revokeNow, "diagnostics.revoke_mcp_token", "tokenId"],
    [t.retry, "diagnostics.retry_workspace_event", "eventId"]]) {
    expect(!!button(label).props.disabled).toBe(role === "reviewer");
    if (role === "reviewer") continue;
    await click(label);
    expect(calls(method)).toHaveLength(0);
    await click(t.confirm);
    expect(calls(method)[0][key]).toBe(id);
  }
});

it("validates limits and announcements before writing and only clears successful new entries", async () => {
  replies["ops.get_config"] = page();
  await render(<OperationsView {...props()} />);
  const action = "ops.upsert_config";
  for (const limit of ["-1", "1.5", "10001"]) await submit({ limit });
  await submit({ enabled: "on", platforms: "web", zh: " " }, 1);
  await submit({ enabled: "on", en: "Notice" }, 1);
  expect(calls(action)).toHaveLength(0);
  for (const limit of ["0", "10000"]) expect(await submit({ limit })).not.toHaveBeenCalled();
  expect(calls(action).map(r => r.value)).toEqual([{ limit: 0 }, { limit: 10000 }]);
  const fields = { key: "example", category: "feature_flag", json: '{"enabled":true}' };
  replies[action] = 409;
  expect(await submit(fields, 4)).not.toHaveBeenCalled();
  replies[action] = {};
  expect(await submit(fields, 4)).toHaveBeenCalledOnce();
  expect(calls(action).at(-1)).toMatchObject({ key: fields.key, value: { enabled: true } });
});

async function waitForText(expected: string) {
  await vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
    expect(text().includes(expected)).toBe(true);
  }, { timeout: 4000, interval: 5 });
}
it.each(["paste", "drop"])("validates a real Kanban package by %s and submits it", async input => {
  await render(<DevToolsView {...props()} />);
  const textarea = root().findByType("textarea");
  await change(textarea, "invalid");
  await waitForText(t.invalidPackage);
  const raw = JSON.stringify(kanban);
  if (input === "paste") await change(textarea, raw);
  else await act(async () => {
    root().findByProps({ className: "drop" }).props.onDrop({ preventDefault() {},
      dataTransfer: { files: [new File([raw], "kanban.navopackage.json")] } });
  });
  await waitForText(t.valid);
  expect(root().findByType("img").props.src).toBe(svgIconDataUrl(kanban.files["icon.svg"].data));
  await submit();
  expect(calls("extensions.create_submission")[0]).toMatchObject({ extensionId: "kanban", sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
});
it("updates the Runtime v2 manifest as capabilities change", async () => {
  await render(<DevToolsView {...props()} />);
  await click(t.generator);
  const manifest = () => JSON.parse(root().findByType("pre").findByType("code").children.join(""));
  expect(manifest().permissions).toEqual([]);
  await act(async () => { root().findAllByType("input").find(n => n.props.type === "checkbox")!.props.onChange({ target: { checked: true } }); });
  expect(manifest()).toMatchObject({ apiVersion: 2, permissions: ["tasks.read"] });
});
it("clears the probe credential synchronously and never renders or persists it", async () => {
  const storage = { setItem: vi.fn() };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", storage);
  await render(<DevToolsView {...props()} />);
  await click(t.probe);
  await change(root().findByType("select"), "tools_list");
  const secret = crypto.randomUUID();
  password.value = secret;
  await act(async () => {
    root().findByType("form").props.onSubmit({ preventDefault() {} });
    expect(password.value.length).toBe(0);
  });
  expect(probeReceived).toBe(true);
  expect(text()).toContain("list_tasks");
  expect(text().includes(secret)).toBe(false);
  expect(storage.setItem.mock.calls.length).toBe(0);
  expect(JSON.stringify(storage).includes(secret)).toBe(false);
});

it.each([
  {
    name: "healthy",
    quota: {
      dbBytes: 16 * 1048576, dbLimitBytes: 500 * 1048576, dbPct: 3.2,
      egressBytes: 0.45 * 1073741824, egressLimitBytes: 5 * 1073741824, egressPct: 9.0,
      egressSource: "estimated", upstreamStatus: "healthy", updatedAt: "2026-12-26T03:00:00Z", adminRecipientsCount: 1,
    },
    expectText: ["Healthy", "Estimated", "9.0%", "1 verified admin"],
    expectAlert: false,
  },
  {
    name: "warning",
    quota: {
      dbBytes: 40 * 1048576, dbLimitBytes: 500 * 1048576, dbPct: 8.0,
      egressBytes: 3.7 * 1073741824, egressLimitBytes: 5 * 1073741824, egressPct: 74.0,
      egressSource: "estimated", upstreamStatus: "warning", updatedAt: "2026-12-26T03:00:00Z", adminRecipientsCount: 2,
    },
    expectText: ["Warning · ≥70%", "74.0%", "2 verified admins"],
    expectAlert: false,
  },
  {
    name: "quota_exceeded",
    quota: {
      dbBytes: 50 * 1048576, dbLimitBytes: 500 * 1048576, dbPct: 10.0,
      egressBytes: 5.1 * 1073741824, egressLimitBytes: 5 * 1073741824, egressPct: 102.0,
      egressSource: "reported", upstreamStatus: "quota_exceeded", lastError: "HTTP 402", updatedAt: "2026-12-26T03:00:00Z", adminRecipientsCount: 0,
    },
    expectText: ["HTTP 402", "Exceeded (402)", "No verified admin email recipients"],
    expectAlert: true,
  },
])("renders ResourceMonitor quota state: $name", async ({ quota, expectText, expectAlert }) => {
  replies["resources.overview"] = {
    limits: { global: 1000, default: 120 },
    databaseBytes: quota.dbBytes,
    peak: 12,
    current: 3,
    usage: [{ source: "scheduled", accepted: 10, denied: 0 }],
    accounts: [],
    alerts: [{ subject: "supabase_egress", severity: quota.upstreamStatus === "warning" ? "warning" : "critical", hits: 1, last_seen: "2026-12-26T03:00:00Z", sent: "2026-12-26T03:01:00Z" }],
    quota,
  };
  await render(<ResourceMonitor t={t} revision={0} />);
  const rendered = text();
  for (const snippet of expectText) expect(rendered).toContain(snippet);
  expect(rendered).toContain("Supabase egress");
  expect(root().findAllByProps({ role: "alert" }).length > 0).toBe(expectAlert);
});
