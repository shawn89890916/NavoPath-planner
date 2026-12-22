import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import MultiAccountSettings from "./MultiAccountSettings";
import { WorkspaceSwitcherBar } from "./WorkspaceSwitcherBar";
import SecondaryWorkspaceTasks from "./SecondaryWorkspaceTasks";
import type { PlannerData } from "../types";

const sampleData: PlannerData = {
  version: 1,
  importedSeedVersion: "test",
  generatedAt: "2026-12-21T00:00:00.000Z",
  goals: [],
  projects: [{ id: "p1", title: "Work Project", category: "project", notes: "", completed: false, color: "#7EA172", createdAt: "2026-12-21T00:00:00.000Z", updatedAt: "2026-12-21T00:00:00.000Z" }],
  tasks: [{
    id: "t1",
    title: "Review Q4 roadmap",
    dueDate: "2026-12-21",
    plannedForDate: "2026-12-21",
    projectId: "p1",
    category: "project",
    priority: "high",
    notes: "",
    goalId: "",
    completed: false,
    estimatedHours: 1,
    createdAt: "2026-12-21T00:00:00.000Z",
    updatedAt: "2026-12-21T00:00:00.000Z",
  }],
  timeEntries: [],
  longTasks: [],
  events: [],
  notes: [],
  drafts: [],
  chat: [],
  aiConversations: [],
  aiMemories: [],
  taskLayouts: {},
};

describe("Multi-account & workspace UI components", () => {
  it("renders signed-in accounts, add-account control, and independent ChatGPT login row in MultiAccountSettings", () => {
    const html = renderToStaticMarkup(
      <MultiAccountSettings
        lang="zh"
        accounts={[
          { id: "acct-1", email: "main@example.com", label: "主账号", color: "#584D3D", addedAt: "2026-12-21T00:00:00.000Z", lastActiveAt: "2026-12-21T00:00:00.000Z" },
          { id: "acct-2", email: "work@example.com", label: "工作区", color: "#7EA172", addedAt: "2026-12-21T00:00:00.000Z", lastActiveAt: "2026-12-21T00:00:00.000Z" },
        ]}
        activeAccountId="acct-1"
        isCloudMode
        cloudConfigured
        onAddAccount={vi.fn()}
        onSwitchAccount={vi.fn()}
        onSwitchToLocalWorkspace={vi.fn()}
        onSignOutAccount={vi.fn()}
        onUpdateAccountMeta={vi.fn()}
        onOpenAiSettings={vi.fn()}
      />,
    );

    expect(html).toContain("多账号与工作区");
    expect(html).toContain("主账号");
    expect(html).toContain("工作区");
    expect(html).toContain("当前工作区");
    expect(html).toContain("已同时登录");
    expect(html).toContain("ChatGPT AI 登录（独立共用额度）");
  });

  it("renders workspace tabs and ChatGPT status indicator in WorkspaceSwitcherBar", () => {
    const html = renderToStaticMarkup(
      <WorkspaceSwitcherBar
        lang="zh"
        accounts={[
          { id: "acct-1", email: "main@example.com", label: "个人", color: "#584D3D", addedAt: "2026-12-21T00:00:00.000Z", lastActiveAt: "2026-12-21T00:00:00.000Z" },
          { id: "acct-2", email: "work@example.com", label: "工作", color: "#7EA172", addedAt: "2026-12-21T00:00:00.000Z", lastActiveAt: "2026-12-21T00:00:00.000Z" },
        ]}
        activeAccountId="acct-1"
        isCloudMode
        viewingWorkspaceId="acct-2"
        chatGptStatus={{ supported: true, connected: true, email: "gpt@example.com", planType: "plus", models: [] }}
        onSelectWorkspace={vi.fn()}
        onOpenAccountSettings={vi.fn()}
        onOpenChatGptSettings={vi.fn()}
      />,
    );

    expect(html).toContain("个人");
    expect(html).toContain("工作");
    expect(html).toContain("本机");
    expect(html).toContain("ChatGPT");
  });

  it("renders secondary workspace tasks grouped by project with switch and copy actions", () => {
    const html = renderToStaticMarkup(
      <SecondaryWorkspaceTasks
        lang="zh"
        today="2026-12-21"
        workspaceId="acct-2"
        account={{ id: "acct-2", email: "work@example.com", label: "工作", color: "#7EA172", addedAt: "2026-12-21T00:00:00.000Z", lastActiveAt: "2026-12-21T00:00:00.000Z" }}
        state={{ workspaceId: "acct-2", data: sampleData, loading: false, error: "", source: "cloud" }}
        switching={false}
        onRefresh={vi.fn()}
        onSwitchWorkspace={vi.fn()}
        onToggleTask={vi.fn()}
        onCopyToActive={vi.fn()}
      />,
    );

    expect(html).toContain("工作");
    expect(html).toContain("切换至此工作区");
    expect(html).toContain("Work Project");
    expect(html).toContain("Review Q4 roadmap");
  });
});
