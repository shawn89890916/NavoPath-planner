import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDefaultSettings } from "../defaultSettings";
import type { CatalogEntry, ExtensionSnapshot } from "../extensions/types";
import { WorkspaceSetup } from "./WorkspaceSetup";
import {
  applyWorkspaceSetupExtensions,
  buildSetupSettingsPatch,
  buildStarterTasks,
} from "./workspaceSetupPresets";

let renderer: ReactTestRenderer | undefined;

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
  return node.children
    .map((child) => (typeof child === "string" ? child : nodeText(child)))
    .join("");
}

function findButtonByText(root: ReactTestInstance, text: string): ReactTestInstance {
  return root.findAllByType("button").find((button) => nodeText(button).includes(text))!;
}

function makeCatalogEntry(id: string, kind: "plugin" | "theme" = "plugin"): CatalogEntry {
  return {
    sourceId: "official",
    sha256: `sha-${id}`,
    downloadUrl: `https://example.com/${id}.navopackage.json`,
    manifest: {
      apiVersion: 1,
      id,
      name: id,
      version: "1.0.0",
      minAppVersion: "2.0.0",
      platforms: ["desktop", "web", "mobile"],
      kind,
      description: id,
      author: "NavoPath",
      ...(kind === "theme" ? { styles: "styles.css" } : { main: "index.js" }),
      permissions: [],
    },
  };
}

describe("WorkspaceSetup", () => {
  it("navigates across 4 steps, switches language + weekStartsOn, validates rhythm, and triggers skip", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const onSkip = vi.fn();
    const onComplete = vi.fn();

    await act(async () => {
      renderer = create(
        <WorkspaceSetup
          settings={{ ...getDefaultSettings(), language: "en", weekStartsOn: 0 }}
          lang="en"
          today="2026-12-14"
          hasExistingTasks={false}
          isDesktopRuntime={false}
          cloudSignedIn={false}
          cloudConfigured={true}
          onComplete={onComplete}
          onSkip={onSkip}
        />,
      );
    });

    const root = renderer!.root;
    expect(nodeText(root.findByType("h1"))).toBe("Language & paper style");

    // Switch language to Chinese and verify immediate UI & preview copy update
    await act(async () => {
      findButtonByText(root, "中文").props.onClick();
    });
    expect(nodeText(root.findByType("h1"))).toBe("语言与纸面风格");

    // Step 1 -> Step 2
    await act(async () => {
      findButtonByText(root, "下一步").props.onClick();
    });
    expect(nodeText(root.findByType("h1"))).toBe("每日时间节奏");

    // Week starts on should have synced to Monday ("1") on zh language switch
    const mondayButton = findButtonByText(root, "周一");
    expect(mondayButton.props["aria-checked"]).toBe(true);

    // Invalid rhythm blocks Next and shows alert
    const timeInputs = root.findAll((node) => node.type === "input" && node.props.type === "time");
    await act(async () => {
      timeInputs[1].props.onChange({ target: { value: "07:00" } });
    });
    expect(nodeText(root.findByProps({ role: "alert" }))).toContain("结束时间需晚于开始时间");
    expect(findButtonByText(root, "下一步").props.disabled).toBe(true);

    // Selecting a rhythm preset restores valid times
    await act(async () => {
      findButtonByText(root, "标准").props.onClick();
    });
    expect(root.findAllByProps({ role: "alert" })).toHaveLength(0);

    // Step 2 -> Step 3
    await act(async () => {
      findButtonByText(root, "下一步").props.onClick();
    });
    expect(nodeText(root.findByType("h1"))).toBe("按场景装配模块");
    expect(nodeText(root.findByProps({ role: "status" }))).toBe("极简执行");
    expect(root.findAllByProps({ className: "df-setup-scenario-title" })[0].findAllByType("svg").length).toBe(1);
    expect(root.findAllByProps({ className: "df-setup-module-toggle" })[0].findAllByType("svg").length).toBeGreaterThanOrEqual(1);

    // Select Study preset, then toggle one module to switch to customized status
    await act(async () => {
      findButtonByText(root, "学生与自学").props.onClick();
    });
    expect(nodeText(root.findByProps({ role: "status" }))).toBe("学生与自学");

    await act(async () => {
      root.findAllByType("button").find((button) => button.props.className === "df-setup-module-toggle" && nodeText(button).includes("天气"))!.props.onClick();
    });
    expect(nodeText(root.findByProps({ role: "status" }))).toBe("已按你的选择自定义");

    // Step 3 -> Step 4
    await act(async () => {
      findButtonByText(root, "下一步").props.onClick();
    });
    expect(nodeText(root.findByType("h1"))).toBe("启动内容与端侧设置");
    expect(JSON.stringify(renderer!.toJSON())).toContain("添加 3 条轻量示例任务");
    expect(JSON.stringify(renderer!.toJSON())).toContain("进入后登录账号");
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("启用桌面小组件");

    // Backtrack directly to Step 1 via visited progress tab
    await act(async () => {
      findButtonByText(root, "外观").props.onClick();
    });
    expect(nodeText(root.findByType("h1"))).toBe("语言与纸面风格");

    // Skip triggers onSkip
    await act(async () => {
      findButtonByText(root, "跳过，使用默认设置").props.onClick();
    });
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("shows desktop controls when isDesktopRuntime is true and hides starter switch when tasks exist", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const getAutoLaunch = vi.fn().mockResolvedValue(true);
    const setAutoLaunch = vi.fn().mockResolvedValue(false);
    vi.stubGlobal("window", { desktopApi: { getAutoLaunch, setAutoLaunch } });

    const onComplete = vi.fn();
    await act(async () => {
      renderer = create(
        <WorkspaceSetup
          settings={{ ...getDefaultSettings(), language: "en" }}
          lang="en"
          today="2026-12-14"
          hasExistingTasks={true}
          isDesktopRuntime={true}
          cloudSignedIn={true}
          cloudConfigured={true}
          onComplete={onComplete}
          onSkip={vi.fn()}
        />,
      );
    });

    const root = renderer!.root;
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        findButtonByText(root, "Next").props.onClick();
      });
    }

    const text = JSON.stringify(renderer!.toJSON());
    expect(text).toContain("Your existing tasks and schedule are preserved");
    expect(text).toContain("Enable Desktop Widget");
    expect(text).not.toContain("Sign in after setup");

    const switches = root.findAllByProps({ role: "switch" });
    expect(switches[2].props["aria-checked"]).toBe(true);
    await act(async () => {
      switches[2].props.onClick();
    });

    await act(async () => {
      findButtonByText(root, "Open workspace").props.onClick();
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    const payload = onComplete.mock.calls[0][0];
    expect(payload.starterTasks).toEqual([]);
    expect(payload.autoLaunchChange).toBe(false);
  });
});

describe("workspaceSetupPresets helpers", () => {
  it("builds 3 starter tasks and aligns legacy feature flags in settings patch", () => {
    const tasks = buildStarterTasks("zh", "2026-12-14");
    expect(tasks).toHaveLength(3);
    expect(tasks.every((t) => t.executionLane === "candidate" && t.plannedForDate === "2026-12-14" && !t.completed)).toBe(true);
    expect(tasks[0].title).toBe("把这条任务拖到右侧时间轴试试");

    const patch = buildSetupSettingsPatch({
      language: "zh",
      appearance: "dark",
      typographyStyle: "sans",
      accentColor: "#2563EB",
      defaultTimelineView: "weekly",
      scheduleDayStartTime: "09:00",
      dayEndTime: "19:00",
      weekStartsOn: 1,
      selectedModules: new Set(["kanban", "habits"]),
      isDesktopRuntime: true,
      desktopWidgetEnabled: false,
      widgetOpenOnLaunch: true,
    });
    expect(patch).toMatchObject({
      language: "zh",
      baseMode: "dark",
      theme: "dark",
      accentColor: "#2563EB",
      executeAccentColor: "#2563EB",
      planningAccentColor: "#2563EB",
      defaultTimelineView: "weekly",
      scheduleDayStartTime: "09:00",
      dayEndTime: "19:00",
      weekStartsOn: 1,
      featureKanbanViewEnabled: true,
      featureHabitsEnabled: true,
      featureMetricsEnabled: false,
      hideAi: true,
      featureWidgetEnabled: false,
      widgetOpenOnLaunch: false,
      setupChecklistDismissed: false,
      setupChecklistDone: [],
    });
  });

  it("installs and enables selected modules, disables unselected ones, applies theme, and recovers from errors", async () => {
    const installed: ExtensionSnapshot["preferences"]["installed"] = {
      "official:metrics": {
        key: "official:metrics",
        sourceId: "official",
        manifest: makeCatalogEntry("metrics").manifest,
        sha256: "sha-metrics",
        enabled: true,
        installedAt: "2026-12-14T00:00:00Z",
        updatedAt: "2026-12-14T00:00:00Z",
      },
    };
    const install = vi.fn(async (entry: CatalogEntry) => {
      if (entry.manifest.id === "weather") throw new Error("network");
      installed[`official:${entry.manifest.id}`] = {
        key: `official:${entry.manifest.id}`,
        sourceId: "official",
        manifest: entry.manifest,
        sha256: entry.sha256,
        enabled: false,
        installedAt: "2026-12-14T00:00:00Z",
        updatedAt: "2026-12-14T00:00:00Z",
      };
    });
    const toggle = vi.fn(async (key: string, enabled: boolean) => {
      if (installed[key]) installed[key].enabled = enabled;
    });
    const selectTheme = vi.fn(async () => {});
    const service = {
      getSnapshot: () => ({ preferences: { installed } } as ExtensionSnapshot),
      install,
      toggle,
      selectTheme,
    };

    const result = await applyWorkspaceSetupExtensions({
      selectedModules: new Set(["kanban", "weather"]),
      selectedThemeId: "sage",
      isDesktopRuntime: true,
      desktopWidgetEnabled: true,
      service,
      getBundled: (id) => makeCatalogEntry(id, id === "sage" ? "theme" : "plugin"),
    });

    expect(install).toHaveBeenCalledWith(expect.objectContaining({ manifest: expect.objectContaining({ id: "kanban" }) }));
    expect(toggle).toHaveBeenCalledWith("official:kanban", true);
    expect(toggle).toHaveBeenCalledWith("official:metrics", false);
    expect(toggle).toHaveBeenCalledWith("official:desktop-widget", true);
    expect(selectTheme).toHaveBeenCalledWith("official:sage");
    expect(result.failedIds).toEqual(["weather"]);
  });
});
