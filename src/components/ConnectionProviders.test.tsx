import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ConnectionProviders from "./ConnectionProviders";
import { SettingActionButton, SettingToggle, SettingTextInput, SettingSelect, SettingDisclosure, SettingRow } from "./SettingsControls";

const mocks = vi.hoisted(() => ({
  snapshot: { preferences: { installed: {} as Record<string, unknown> }, catalog: [], settingsPages: [] as unknown[], safeMode: false, busy: false, status: {} },
  request: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock("../extensions/service", () => ({ extensionService: { subscribe: () => () => {}, getSnapshot: () => mocks.snapshot } }));
vi.mock("../extensions/ExtensionMount", () => ({ ExtensionMount: () => <div>PLUGIN MANAGEMENT</div> }));
vi.mock("./CalendarFeedManager", () => ({ default: ({ historyOnly }: { historyOnly?: boolean }) => <div>{historyOnly ? "HISTORY LINK" : "SHARED LINK"}</div> }));

let renderer: ReactTestRenderer | undefined;
const navigate = vi.fn();
const props = { lang: "en" as const, onSelect: navigate, errorMessage: String, caldav: <div>CALDAV</div>, externalCalendar: <div>EXTERNAL</div>, mcp: <div>MCP SETTINGS</div>, bridge: <div>BRIDGE</div> };
const output = () => JSON.stringify(renderer?.toJSON());
const view = async (anchor?: string) => { await act(async () => { const element = <ConnectionProviders {...props} anchor={anchor} />; if (renderer) renderer.update(element); else renderer = create(element); }); };
const advanced = async (open: boolean) => {
  await act(async () => renderer!.root.findByType(SettingDisclosure).props.onToggle(open));
};
const click = async (label: string) => {
  const button = renderer!.root.findAllByType(SettingActionButton).find(node => node.props.children === label);
  if (!button) throw new Error("Missing action: " + label);
  await act(async () => button.props.onClick());
};
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.snapshot.preferences.installed = {};
  mocks.snapshot.settingsPages = [];
  mocks.request.mockReset().mockResolvedValue({ pairId: "pair", status: "active", conflicts: [] });
  mocks.revoke.mockReset();
  navigate.mockClear();
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("window", { plannerApi: {
    getAuthState: async () => ({ mode: "cloud", user: { id: "account" } }),
    requestSuperProductivitySync: mocks.request,
    getCalDavCredential: async () => null,
    listExternalCalendars: async () => ({ sources: [{}] }),
    listCalendarFeedTokens: async () => [{ id: "token" }],
    revokeCalendarFeedToken: mocks.revoke,
  }, setInterval: () => 1, clearInterval: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
});
afterEach(async () => { if (renderer) await act(async () => renderer!.unmount()); renderer = undefined; vi.unstubAllGlobals(); });

function installed() {
  mocks.snapshot.preferences.installed = { "official:super-productivity-sync": { enabled: true, manifest: { id: "super-productivity-sync" } } };
  mocks.snapshot.settingsPages = [{ id: "page", owner: "official:super-productivity-sync", name: "Super Productivity Sync" }];
}
describe("compact connection navigation", () => {
  it("shows paired apps, shows available providers and keeps credentials separate", async () => {
    installed();
    await view();
    expect(output()).toContain("Super Productivity");
    expect(output()).toContain("Paired");
    expect(output()).toContain("Notion Calendar");
    expect(output()).not.toContain("SHARED LINK");
    expect(output()).not.toContain("Other connections");
    await view("connection-add");
    expect(output()).toContain("Notion Calendar");
    expect(output()).not.toContain("Super Productivity");
    await view("connection-advanced");
    expect(output()).toContain("Shared calendar subscription");
    expect(output()).not.toContain("SHARED LINK");
    await view("calendar-feed");
    expect(output()).toContain("SHARED LINK");
    expect(mocks.revoke).not.toHaveBeenCalled();
  });
  it("combines catalog categories, intersects search, and resets to All", async () => {
    await view();
    const filter = (text: string) => renderer!.root.findAllByType("button").find(b => b.props.children === text)!;
    const toggle = async (text: string) => { await act(async () => filter(text).props.onClick()); };
    await toggle("Calendars");
    expect(output()).toContain("Apple Calendar"); expect(output()).not.toContain("Todoist");
    await toggle("Tasks");
    expect(filter("Calendars").props["aria-pressed"]).toBe(true);
    expect(filter("Tasks").props["aria-pressed"]).toBe(true);
    expect(output()).toContain("Apple Calendar"); expect(output()).toContain("Todoist");
    await act(async () => renderer!.root.findByType(SettingTextInput).props.onChange("todoist"));
    expect(output()).toContain("Todoist"); expect(output()).not.toContain("Apple Calendar");
    await toggle("Tasks");
    expect(output()).toContain("No matching apps");
    await toggle("Calendars");
    expect(filter("All").props["aria-pressed"]).toBe(true); expect(output()).toContain("Todoist");
    await toggle("Notes & reading"); await toggle("All");
    expect(filter("Notes & reading").props["aria-pressed"]).toBe(false);
    expect(filter("All").props["aria-pressed"]).toBe(true);
  });
  it("does not repeat the connector name below the detail page heading", async () => {
    await view("connection-apple-calendar");
    expect(output()).not.toContain("Apple Calendar");
    expect(output()).toContain("Read-only calendar subscription");
  });
  it("distinguishes Todoist eligibility from a failed directory lookup and private service rollout", async () => {
    window.plannerApi.requestConnection = async () => { throw Error("temporary"); };
    await view("connection-add");
    const todoistStatus = () => renderer!.root.findAllByType(SettingRow).find(row => row.props.title?.props?.id === "todoist")?.props.control?.props?.children;
    expect(todoistStatus()).toBe("Could not check");
    window.plannerApi.requestConnection = async () => ({ enabled: [], links: [] });
    await act(async () => renderer!.unmount()); renderer=undefined;
    await view("connection-add");
    expect(todoistStatus()).toBe("Unavailable");
    window.plannerApi.requestConnection = async () => ({ enabled: ["todoist"], links: [
      { provider: "todoist", account: "test", writable: true, scope: "all", rule: { write: true } },
    ] });
    await act(async () => renderer!.unmount()); renderer=undefined;
    await view("connection-todoist");
    expect(output()).not.toContain("Choose task");
  });
  it("sends only the selected native task after explicit confirmation", async () => {
    const requests: import("../connectionsApi").ConnectionRequest[] = [];
    const task = { id: "native-1", title: "Water the plants", dueDate: "2026-12-20" };
    window.plannerApi.requestConnection = async request => {
      requests.push(request);
      if (request.action === "list")
        return { enabled: ["todoist"], todoistExportAvailable: true, links: [{ provider: "todoist", writable: true, account: "test", scope: "all", rule: { write: true } }] };
      if (request.action === "exportPreview")
        return { exportPage:request.exportPage, exportProject:request.exportProject, exportGroups:[{project:"study",total:212}], exportDestination: "Todoist Inbox", exportTasks: [{ ...task, fingerprint: "snapshot" }] };
      return { exported: 1 };
    };
    await view("connection-todoist");
    expect(output()).not.toContain("Send selected task");
    await click("Choose task");
    expect(output()).toContain("Todoist Inbox");
    const confirm = () => renderer!.root.findAllByType(SettingActionButton).find(x => x.props.children === "Send selected task")!;
    expect(confirm().props.disabled).toBe(true);
    expect(requests.filter(r => r.action === "exportConfirm")).toHaveLength(0);
    const select = renderer!.root.findAllByType(SettingSelect).find(x => x.props.ariaLabel === "Task to send")!;
    await act(async () => select.props.onChange(task.id));
    expect(confirm().props.disabled).toBe(false);
    await click("Next");
    expect(requests.at(-1)).toMatchObject({action:"exportPreview",exportPage:1});
    expect(confirm().props.disabled).toBe(true);
    const projectChoice = renderer!.root.findAllByType(SettingSelect).find(x=>x.props.ariaLabel==="Source project")!;
    await act(async()=>projectChoice.props.onChange("p:study"));
    expect(requests.at(-1)).toMatchObject({action:"exportPreview",exportPage:0,exportProject:"study"});
    await act(async()=>renderer!.root.findAllByType(SettingSelect).find(x=>x.props.ariaLabel==="Task to send")!.props.onChange(task.id));
    await click("Send selected task");
    expect(requests.filter(r => r.action === "exportConfirm")).toEqual([
      expect.objectContaining({ provider: "todoist", exportTask: task, fingerprint: "snapshot" }),
    ]);
  });
  it("requires explicit write selection and a fresh preview when a label changes", async () => {
    const requests: import("../connectionsApi").ConnectionRequest[] = [];
    window.plannerApi.requestConnection = async request => {
      requests.push(request);
      return request.action === "list"
        ? { enabled: ["todoist"], links: [{ provider: "todoist", writable: true, account: "test" }] }
        : { tasks: [{ title: "Demo", externalId: "one" }], fingerprint: "preview" };
    };
    await view("connection-todoist");
    await click("Preview tasks");
    expect(requests.find(r => r.action === "preview")?.rule?.write).toBeFalsy();
    expect(output()).toContain("Confirm import");
    await act(async () => renderer!.root.findByType(SettingToggle).props.onChange(true));
    expect(output()).not.toContain("Confirm import");
    await click("Preview tasks");
    expect(output()).toContain("Confirm two-way sync");
    await act(async () => renderer!.root.findByType(SettingTextInput).props.onChange("Work"));
    expect(output()).not.toContain("Confirm two-way sync");
    await click("Preview tasks");
    await click("Confirm two-way sync");
    expect(requests.find(r => r.action === "confirm")).toMatchObject({ rule: { label: "Work", write: true }, fingerprint: "preview" });
  });
  it("guides a connected Linear account through preview, confirmation and management", async () => {
    let scope = "";
    const account = "internal-linear-id";
    window.plannerApi.requestConnection = async r => {
      if (r.action === "preview") return { tasks: [{ externalId: "one", title: "Plan" }], fingerprint: "verified" };
      if (r.action === "confirm" && r.fingerprint === "verified") scope = r.scope || "";
      return { enabled: ["linear"], links: [{ provider: "linear", account, scope }] };
    };
    await view();
    expect(output()).not.toContain(account);
    await view("connection-linear");
    expect(output()).not.toContain(account);
    expect(output()).not.toContain("Replace key");
    expect(output()).not.toContain("Disconnect");
    await click("Preview tasks");
    expect(scope).toBe("");
    expect(output()).toContain("Plan");
    expect(output()).toContain("Connected · Review import");
    await click("Confirm import");
    expect(scope).toBe("all");
    expect(output()).toContain("Refresh");
    expect(output()).not.toContain("Preview tasks");
    await click("Edit scope");
    expect(output()).toContain("Preview tasks");
    await click("Cancel changes");
    await advanced(true);
    expect(output()).toContain("Replace key");
    await click("Disconnect");
    expect(output()).toContain("Confirm");
    await advanced(false);
    expect(output()).not.toContain("Replace key");
    expect(output()).not.toContain("Disconnect");
  });
  it("lets GitHub users save an empty feed and invalidates previews after a scope change", async () => {
    let scope = "";
    const requests: import("../connectionTypes").ConnectionRequest[] = [];
    window.plannerApi.requestConnection = async r => {
      requests.push(r);
      if (r.action === "preview") return { tasks: [], fingerprint: "scope-" + r.scope };
      if (r.action === "confirm") scope = r.scope!;
      return { enabled: ["github"], links: [{ provider: "github", account: "private-gh", scope }] };
    };
    await view("connection-github");
    await click("Preview tasks");
    expect(output()).toContain("No matching tasks");
    const filter = renderer!.root.findAllByType(SettingSelect).find(x => x.props.ariaLabel === "Scope")!;
    await act(async () => filter.props.onChange("dated"));
    expect(output()).not.toContain("Save and check automatically");
    await click("Preview tasks");
    await click("Save and check automatically");
    expect(requests.find(r => r.action === "confirm")).toMatchObject({ scope: "dated", fingerprint: "scope-dated" });
    expect(output()).toContain("With due dates");
    expect(output()).not.toContain("private-gh");
  });
  it("requires both Notion fields before binding and clears credentials when disclosure closes", async () => {
    let bound = false;
    window.plannerApi.requestConnection = async r => {
      if (r.action === "bind") bound = r.access === "fake-key" && r.sourceId === "fake-id";
      return { enabled: ["notion"], links: bound ? [{provider: "notion", account: "hidden-source"}] : [] };
    };
    await view("connection-notion");
    const fields = () => renderer!.root.findAllByType(SettingTextInput);
    const connect = () => renderer!.root.findAllByType(SettingActionButton).find(b => b.props.children === "Connect")!;
    await act(async () => fields()[0].props.onChange("fake-key"));
    expect(connect().props.disabled).toBe(true);
    await act(async () => fields()[1].props.onChange("fake-id"));
    expect(connect().props.disabled).toBe(false);
    await click("Connect");
    expect(output()).toContain("Preview tasks");
    expect(output()).not.toContain("hidden-source");
    expect(fields()).toHaveLength(0);
    await advanced(true);
    await act(async () => fields()[0].props.onChange("volatile"));
    await advanced(false);
    await advanced(true);
    expect(fields()[0].props.value).toBe("");
  });
  it("keeps paused Todoist read-only until resumed and hides reauthorization in advanced settings", async () => {
    let paused = true;
    window.plannerApi.requestConnection = async r => {
      if (r.action === "pause") paused = !!r.paused;
      return { enabled: ["todoist"], links: [{provider: "todoist", account: "hidden", paused, scope: "all"}] };
    };
    await view("connection-todoist");
    expect(output()).not.toContain("Refresh");
    expect(output()).not.toContain("Reauthorize");
    await click("Resume");
    expect(output()).toContain("Refresh");
    await advanced(true);
    expect(output()).toContain("Reauthorize");
    expect(output()).toContain("Grant read/write");
    await advanced(false);
    await click("Pause");
    expect(output()).toContain("Resume");
    expect(output()).not.toContain("Edit scope");
  });
  it("does not let a late preview follow the user across an account switch", async () => {
    let onFocus!: () => void, complete!: () => void;
    window.addEventListener = ((type: string, fn: () => void) => { if (type === "focus") onFocus = fn; }) as typeof window.addEventListener;
    let owner = "first";
    window.plannerApi.getAuthState = (async () => ({ mode: "cloud", user: { id: owner } })) as typeof window.plannerApi.getAuthState;
    window.plannerApi.requestConnection = async r => r.action === "preview"
      ? new Promise(resolve => { complete = () => resolve({ tasks: [{externalId: "one", title: "old-account-task"}], fingerprint: "old" }); })
      : { enabled: ["linear"], links: [{provider: "linear", account: "same-provider"}] };
    await view("connection-linear");
    const preview = renderer!.root.findAllByType(SettingActionButton).find(node => node.props.children === "Preview tasks")!;
    await act(async () => { void preview.props.onClick(); });
    expect(renderer!.root.findAllByType(SettingSelect).every(x => x.props.disabled)).toBe(true);
    owner = "second";
    await act(async () => { onFocus(); });
    await act(async () => { complete(); });
    expect(output()).not.toContain("old-account-task");
    expect(output()).not.toContain("Confirm import");
    expect(output()).toContain("Preview tasks");
  });
  it("never offers unverified authorizations and clears the one-time secret on navigation", async () => {
    let connected = false;
    window.plannerApi.requestConnection = vi.fn(async ({ action }: import("../connectionsApi").ConnectionRequest) => {
      if (action === "rotate") { connected = true; return { secret: "only-once" }; }
      return { enabled: [], links: connected ? [{ provider: "webhook", account: "Webhook" }] : [] };
    });
    await view();
    expect(output()).toContain("Unavailable");
    expect(output()).not.toContain("Connect Todoist");
    await view("connection-webhook");
    await click("Generate");
    expect(output()).toContain("only-once");
    await view();
    expect(output()).not.toContain("only-once");
    await view("connection-webhook");
    expect(output()).not.toContain("only-once");
    await click("Rotate");
    expect(output()).toContain("Confirm");
    expect(vi.mocked(window.plannerApi.requestConnection!).mock.calls.filter(([r]) => r.action === "rotate")).toHaveLength(1);
  });
  it("hides pairing and history controls for a paired app until requested", async () => {
    installed();
    await view("connection-super-productivity");
    expect(output()).toContain("remote availability unknown");
    expect(output()).not.toContain("PLUGIN MANAGEMENT");
    expect(output()).not.toContain("HISTORY LINK");
    expect(output()).not.toContain("SP companion");
    await click("Set up");
    expect(output()).toContain("HISTORY LINK");
    await click("Open");
    expect(output()).toContain("PLUGIN MANAGEMENT");
  });
  it("only shows installation after the user starts an unpaired setup", async () => {
    mocks.request.mockRejectedValue(new Error("Connection not found"));
    await view("connection-super-productivity");
    expect(output()).toContain("Not paired");
    expect(output()).not.toContain("Install and enable");
    await click("Connect");
    expect(output()).toContain("Install and enable");
    expect(output()).not.toContain("PLUGIN MANAGEMENT");
  });
  it("reveals the actual conflict management page and never marks sync healthy", async () => {
    installed();
    mocks.request.mockResolvedValue({ pairId: "pair", status: "active", conflicts: [{}] });
    await view("connection-super-productivity");
    expect(output()).toContain("Sync conflicts");
    expect(output()).toContain("1 conflicts need review");
    expect(output()).toContain("PLUGIN MANAGEMENT");
  });
});
