import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AccountWorkspaceSwitcher from "./AccountWorkspaceSwitcher";
import OAuthConsentPage from "../OAuthConsentPage";

let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  if (renderer) {
    await act(async () => {
      renderer!.unmount();
    });
  }
  renderer = undefined;
  vi.unstubAllGlobals();
});

function nodeText(node: ReactTestInstance): string {
  return node.children.map((c) => (typeof c === "string" ? c : nodeText(c))).join("");
}

describe("AccountWorkspaceSwitcher core interactions", () => {
  it("supports switching, creating, editing default/custom spaces, and two-step deletion in compact sheet mode", async () => {
    const onSwitchWorkspace = vi.fn().mockResolvedValue(undefined);
    const onCreateWorkspace = vi.fn().mockResolvedValue(undefined);
    const onEditWorkspace = vi.fn().mockResolvedValue(undefined);
    const onDeleteWorkspace = vi.fn().mockResolvedValue({ deletedId: "ws-2", revokedTokenCount: 1 });
    const onSwitchAccount = vi.fn().mockResolvedValue(undefined);
    const onSwitchToLocal = vi.fn().mockResolvedValue(undefined);
    const onOpenSettings = vi.fn();

    vi.stubGlobal("crypto", { randomUUID: () => "33333333-3333-4333-8333-333333333333" });

    await act(async () => {
      renderer = create(
        <AccountWorkspaceSwitcher
          compact
          lang="zh"
          isCloudMode
          cloudConfigured
          accounts={[
            { id: "acct-1", email: "a@example.com", label: "主账号", addedAt: "", lastActiveAt: "" },
          ]}
          activeAccountId="acct-1"
          activeEmail="a@example.com"
          workspaces={[
            { id: "", title: "", icon: "home", isDefault: true },
            { id: "ws-2", title: "研究空间", icon: "book", isDefault: false },
          ]}
          activeWorkspaceId=""
          onSwitchWorkspace={onSwitchWorkspace}
          onCreateWorkspace={onCreateWorkspace}
          onEditWorkspace={onEditWorkspace}
          onDeleteWorkspace={onDeleteWorkspace}
          onSwitchAccount={onSwitchAccount}
          onSwitchToLocal={onSwitchToLocal}
          onOpenSettings={onOpenSettings}
        />,
      );
    });

    const root = renderer!.root;
    // Open sheet
    const trigger = root.findByProps({ className: "df-space-switcher-trigger" });
    await act(async () => { trigger.props.onClick(); });

    // Switch to custom space
    const researchOption = root.findAllByType("button").find((b) => b.props.role === "option" && nodeText(b).includes("研究空间"))!;
    await act(async () => { await researchOption.props.onClick(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("ws-2", "研究空间");

    // Reopen sheet -> Edit default space
    await act(async () => { trigger.props.onClick(); });
    const editDefaultBtn = root.findAllByType("button").find((b) => b.props["aria-label"] === "重命名「默认工作空间」")!;
    await act(async () => { editDefaultBtn.props.onClick(); });
    const editInput = root.findByProps({ "aria-label": "工作空间名称" });
    await act(async () => { editInput.props.onChange({ target: { value: "日常规划" } }); });
    const editForm = root.findByProps({ className: "df-space-inline-form" });
    await act(async () => { await editForm.props.onSubmit({ preventDefault: () => undefined }); });
    expect(onEditWorkspace).toHaveBeenCalledWith({ id: "", title: "日常规划", icon: "home", isDefault: true });

    // Two-step delete custom space
    const deleteBtn = root.findAllByType("button").find((b) => b.props["aria-label"] === "删除「研究空间」")!;
    await act(async () => { deleteBtn.props.onClick(); });
    expect(onDeleteWorkspace).not.toHaveBeenCalled();
    const confirmDelete = root.findAllByType("button").find((b) => nodeText(b).trim() === "删除")!;
    await act(async () => { await confirmDelete.props.onClick(); });
    expect(onDeleteWorkspace).toHaveBeenCalledWith("ws-2");

    // Create workspace
    const newBtn = root.findAllByType("button").find((b) => nodeText(b).includes("新建工作空间"))!;
    await act(async () => { newBtn.props.onClick(); });
    const newInput = root.findByProps({ "aria-label": "新工作空间名称" });
    await act(async () => { newInput.props.onChange({ target: { value: "写作空间" } }); });
    const createForm = root.findByProps({ className: "df-space-inline-form" });
    await act(async () => { await createForm.props.onSubmit({ preventDefault: () => undefined }); });
    expect(onCreateWorkspace).toHaveBeenCalledWith({
      id: "33333333-3333-4333-8333-333333333333",
      title: "写作空间",
      icon: "folder",
    });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("33333333-3333-4333-8333-333333333333", "写作空间");
  });
});

describe("OAuthConsentPage account switching", () => {
  it("switches account and reloads OAuth authorization details for the new account", async () => {
    const store = new Map<string, string>([
      ["navopath.accounts.v1", JSON.stringify({
        activeAccountId: "acct-1",
        accounts: [
          { id: "acct-1", email: "a@example.com", label: "主号", addedAt: "", lastActiveAt: "" },
          { id: "acct-2", email: "b@example.com", label: "工作号", addedAt: "", lastActiveAt: "" },
        ],
      })],
    ]);
    let currentUser = { id: "acct-1", email: "a@example.com" };
    const getAuthState = vi.fn(async () => ({ mode: "cloud", user: currentUser, configured: true }));
    const getOAuthAuthorizationDetails = vi.fn(async () => ({
      data: { authorization_id: "auth-123", client: { name: "Claude" }, scope: "openid email", redirect_uri: "https://client.test/cb" },
      error: null,
    }));
    const switchAccount = vi.fn(async (id: string) => {
      currentUser = { id, email: id === "acct-2" ? "b@example.com" : "a@example.com" };
      return { user: currentUser };
    });

    vi.stubGlobal("navigator", { language: "zh-CN" });
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    vi.stubGlobal("window", {
      location: { search: "?authorization_id=auth-123", assign: vi.fn() },
      localStorage: globalThis.localStorage,
      plannerApi: { getAuthState, getOAuthAuthorizationDetails, switchAccount },
    });

    await act(async () => {
      renderer = create(<OAuthConsentPage />);
    });
    expect(getOAuthAuthorizationDetails).toHaveBeenCalledTimes(1);
    expect(nodeText(renderer!.root.findByProps({ className: "oauth-consent-account" }))).toContain("a@example.com");

    const select = renderer!.root.findByType("select");
    await act(async () => {
      await select.props.onChange({ target: { value: "acct-2" } });
    });

    expect(switchAccount).toHaveBeenCalledWith("acct-2");
    expect(getOAuthAuthorizationDetails).toHaveBeenCalledTimes(2);
    expect(nodeText(renderer!.root.findByProps({ className: "oauth-consent-account" }))).toContain("b@example.com");
  });
});

it("tucks workspaces into N even with multiple spaces and reports identity cue", async () => {
  let receivedCue = false;
  const props = {
    lang: "en" as const, isCloudMode: true, cloudConfigured: true, accounts: [], activeAccountId: null,
    activeEmail: "a@example.com", activeWorkspaceId: "",
    brand: (_label: string, _toggle: () => void, _open: boolean, hasCue: boolean) => {
      receivedCue = hasCue;
      return <button>N</button>;
    },
    workspaces: [{ id: "", title: "Home", isDefault: true, icon: "home" }],
    onSwitchWorkspace: vi.fn(), onCreateWorkspace: vi.fn(), onEditWorkspace: vi.fn(), onDeleteWorkspace: vi.fn(),
    onSwitchAccount: vi.fn(), onSwitchToLocal: vi.fn(), onOpenSettings: vi.fn(),
  };
  await act(async () => { renderer = create(<AccountWorkspaceSwitcher {...props} />); });
  expect(renderer!.root.findAllByType("button")).toHaveLength(1);
  expect(receivedCue).toBe(false);
  await act(async () => renderer!.update(<AccountWorkspaceSwitcher {...props} activeWorkspaceId="x"
    workspaces={[...props.workspaces, { id: "x", title: "Work", isDefault: false, icon: "book" }]} />));
  expect(renderer!.root.findAllByType("button")).toHaveLength(1);
  expect(receivedCue).toBe(true);
});
