import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import MultiAccountSettings from "./MultiAccountSettings";
import AccountWorkspaceSwitcher from "./AccountWorkspaceSwitcher";
import McpTokenManager from "./McpTokenManager";

describe("Multi-account & unified workspace switcher UI", () => {
  it("renders signed-in accounts cleanly without ChatGPT login row or workspace mixing", () => {
    const html = renderToStaticMarkup(
      <MultiAccountSettings
        lang="zh"
        accounts={[
          { id: "acct-1", email: "main@example.com", label: "主账号", addedAt: "2026-12-21T00:00:00.000Z", lastActiveAt: "2026-12-21T00:00:00.000Z" },
          { id: "acct-2", email: "work@example.com", label: "工作号", addedAt: "2026-12-21T00:00:00.000Z", lastActiveAt: "2026-12-21T00:00:00.000Z" },
        ]}
        activeAccountId="acct-1"
        isCloudMode
        cloudConfigured
        onAddAccount={vi.fn()}
        onSwitchAccount={vi.fn()}
        onSwitchToLocalWorkspace={vi.fn()}
        onSignOutAccount={vi.fn()}
        onUpdateAccountMeta={vi.fn()}
      />,
    );

    expect(html).toContain("已登录账号");
    expect(html).toContain("主账号");
    expect(html).toContain("工作号");
    expect(html).toContain("当前账号");
    expect(html).not.toContain("ChatGPT");
    expect(html).not.toContain("NavoAI");
  });

  it("renders top-bar AccountWorkspaceSwitcher trigger with monochrome icon and active workspace label", () => {
    const html = renderToStaticMarkup(
      <AccountWorkspaceSwitcher
        lang="zh"
        isCloudMode
        cloudConfigured
        accounts={[
          { id: "acct-1", email: "main@example.com", label: "主账号", addedAt: "2026-12-21T00:00:00.000Z", lastActiveAt: "2026-12-21T00:00:00.000Z" },
        ]}
        activeAccountId="acct-1"
        activeEmail="main@example.com"
        workspaces={[
          { id: "", title: "", icon: "home", isDefault: true },
          { id: "11111111-1111-4111-8111-111111111111", title: "研究空间", icon: "book", isDefault: false },
        ]}
        activeWorkspaceId="11111111-1111-4111-8111-111111111111"
        onSwitchWorkspace={vi.fn()}
        onCreateWorkspace={vi.fn()}
        onEditWorkspace={vi.fn()}
        onDeleteWorkspace={vi.fn()}
        onSwitchAccount={vi.fn()}
        onSwitchToLocal={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(html).toContain("研究空间");
    expect(html).toContain("df-space-switcher-trigger");
    expect(html).toContain("<svg");
    expect(html).not.toContain("📚");
    expect(html).not.toContain("🏠");
  });

  it("renders McpTokenManager with account/workspace identity bar and workspace scope selector", () => {
    vi.stubGlobal("window", {
      plannerApi: {
        listMcpTokens: vi.fn().mockResolvedValue([]),
        createMcpToken: vi.fn(),
        revokeMcpToken: vi.fn(),
      },
    });
    try {
      const html = renderToStaticMarkup(
        <McpTokenManager
          lang="zh"
          signedIn
          authEmail="main@example.com"
          activeWorkspaceId="11111111-1111-4111-8111-111111111111"
          workspaces={[
            { id: "", title: "", icon: "home", isDefault: true },
            { id: "11111111-1111-4111-8111-111111111111", title: "研究空间", icon: "book", isDefault: false },
          ]}
        />,
      );

      expect(html).toContain("main@example.com");
      expect(html).toContain("当前空间：研究空间");
      expect(html).toContain("空间范围");
      expect(html).toContain("全部空间");
      expect(html).toContain("仅当前空间（研究空间）");
      expect(html).toContain("仅「默认工作空间」");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
