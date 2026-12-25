import { describe, expect, it } from "vitest";
import {
  NAVOPATH_SCHEDULE_SKILL_INSTALL_COMMAND,
  NAVOPATH_SCHEDULE_SKILL_PAGE,
  NAVOPATH_SCHEDULE_SKILL_RAW,
  buildNavoPathAgentSetupPrompt,
} from "./mcpAgentSetup";

describe("buildNavoPathAgentSetupPrompt", () => {
  it("includes the install sources, multi-workspace discovery, and account-specific MCP credentials", () => {
    const prompt = buildNavoPathAgentSetupPrompt({
      endpoint: "https://mcp.example.test/mcp",
      token: "nvp_account_token",
      language: "zh",
    });

    expect(prompt).toContain(NAVOPATH_SCHEDULE_SKILL_INSTALL_COMMAND);
    expect(prompt).toContain(NAVOPATH_SCHEDULE_SKILL_PAGE);
    expect(prompt).toContain(NAVOPATH_SCHEDULE_SKILL_RAW);
    expect(prompt).toContain("URL：https://mcp.example.test/mcp");
    expect(prompt).toContain("Authorization：Bearer nvp_account_token");
    expect(prompt).toContain("list_workspaces");
    expect(prompt).toContain("list_projects");
    expect(prompt).toContain("workspaceId");
  });

  it("produces locked-workspace guidance when token is scoped to a single workspace", () => {
    const prompt = buildNavoPathAgentSetupPrompt({
      endpoint: "https://mcp.example.test/mcp",
      token: "nvp_scoped_token",
      language: "en",
      scopeMode: "workspace",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      workspaceTitle: "Research",
    });

    expect(prompt).toContain("Install the NavoPath Schedule skill");
    expect(prompt).toContain("Transport: Streamable HTTP");
    expect(prompt).toContain("Authorization: Bearer nvp_scoped_token");
    expect(prompt).toContain('Locked to "Research" (ID: 11111111-1111-4111-8111-111111111111)');
    expect(prompt).toContain("do not write it to project files");
  });
});
