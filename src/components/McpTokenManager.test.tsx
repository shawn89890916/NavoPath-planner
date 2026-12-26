import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import McpTokenManager from "./McpTokenManager";

let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("window", {
    plannerApi: {
      listMcpTokens: vi.fn().mockResolvedValue([]),
      createMcpToken: vi.fn().mockResolvedValue({
        token: "nvp_test_token",
        metadata: { id: "tok-1", name: "Test", tokenPrefix: "nvp_test", scopeMode: "workspace", createdAt: "2026-12-26T00:00:00Z" },
      }),
      revokeMcpToken: vi.fn().mockResolvedValue(undefined),
    },
    location: { origin: "https://navopath.com" },
    setTimeout,
  });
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

describe("McpTokenManager default workspace scope", () => {
  it("defaults to current when inside a custom workspace and all when in default workspace", async () => {
    const workspaces = [
      { id: "", title: "", icon: "home", isDefault: true },
      { id: "36260d1b-7671-4d76-9458-34b189d2e224", title: "Capsin", icon: "briefcase", isDefault: false },
    ];

    await act(async () => {
      renderer = create(
        <McpTokenManager
          lang="zh"
          signedIn
          authEmail="owner@example.com"
          workspaces={workspaces}
          activeWorkspaceId="36260d1b-7671-4d76-9458-34b189d2e224"
        />,
      );
    });

    const select = renderer!.root.findByProps({ id: "mcp-token-scope" });
    expect(select.props.value).toBe("current");

    await act(async () => {
      renderer!.update(
        <McpTokenManager
          lang="zh"
          signedIn
          authEmail="owner@example.com"
          workspaces={workspaces}
          activeWorkspaceId=""
        />,
      );
    });

    const updatedSelect = renderer!.root.findByProps({ id: "mcp-token-scope" });
    expect(updatedSelect.props.value).toBe("all");
  });
});
