import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDefaultSettings } from "../defaultSettings";
import { defaultExtensionPreferences } from "../extensions/packages";
import type { CatalogEntry, ExtensionSnapshot } from "../extensions/types";
import { ONBOARDING_START, pendingCloudSetup } from "../onboarding";
import { WorkspaceSetup } from "./WorkspaceSetup";
import {
  applyWorkspaceSetupExtensions,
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
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  it("applies the pending device choices once for a new cloud account", async () => {
    const settings = { ...getDefaultSettings(), ...ONBOARDING_START };
    const draft = { settingsPatch: { language: "zh", theme: "dark" } as const, starterTasks: [], applyExtensions: vi.fn() };
    const pending = { current: pendingCloudSetup(settings, draft) };
    const onComplete = vi.fn();
    await act(async () => {
      renderer = create(<WorkspaceSetup settings={settings} lang="en" today="2026-12-15"
        hasExistingTasks={false} isDesktopRuntime={false} cloudSignedIn cloudConfigured
        pending={pending} onComplete={onComplete} onSkip={vi.fn()} />);
    });
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(draft);
    expect(pending.current).toBeNull();
  });

  it.each(["done", "schedule", "add"] as const)("discards device choices for an existing cloud account at %s", step => {
    const settings = getDefaultSettings();
    settings.workspaceGuideStep = step;
    settings.language = "en";
    settings.theme = "light";
    const kanban = { ...makeCatalogEntry("kanban"), key: "official:kanban", enabled: true, installedAt: "2026-12-01" };
    settings.extensions = { ...defaultExtensionPreferences(), installed: { "official:kanban": kanban } };
    const draft = { settingsPatch: { language: "zh", theme: "dark" }, starterTasks: [], applyExtensions: vi.fn() };
    expect(pendingCloudSetup(settings, draft)).toBeNull();
    expect(settings).toMatchObject({ workspaceGuideStep: step, language: "en", theme: "light",
      extensions: { installed: { "official:kanban": { enabled: true } } } });
    expect(draft.applyExtensions).not.toHaveBeenCalled();
  });

  it("navigates across three steps and starts locally", async () => {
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
    const click = async (text: string) => act(async () => { await findButtonByText(root, text).props.onClick(); });
    await click("中文");
    await click("深色");
    expect(root.findByType("main").props["data-theme"]).toBe("dark");
    expect(root.findAllByType("aside")).toHaveLength(0);
    expect(root.findAllByType("input")).toHaveLength(0);
    expect(root.findAllByType("h2").map(nodeText)).toEqual(["语言", "外观"]);
    await click("下一步");
    expect(root.findAllByType("button").filter(button => button.props["aria-pressed"])).toHaveLength(4);
    expect(findButtonByText(root, "看板")).toBeUndefined();
    await click("看看社区的插件");
    expect(findButtonByText(root, "看板").props["aria-pressed"]).toBe(false);
    await click("下一步");
    await click("暂不登录");
    const patch = onComplete.mock.calls[0][0].settingsPatch;
    expect(patch).toMatchObject({ weekStartsOn: 1, language: "zh" });
    expect(patch).not.toHaveProperty("dayEndTime");
    expect(patch).not.toHaveProperty("scheduleDayStartTime");
    expect(onComplete.mock.calls[0][0].starterTasks).toHaveLength(3);
  });
  it("keeps existing tasks and manual week preference on desktop without cloud configuration", async () => {
    const onComplete = vi.fn(), onSkip = vi.fn();
    await act(async () => {
      renderer = create(<WorkspaceSetup settings={{ ...getDefaultSettings(), language: "en", weekStartsOn: 1 }}
        lang="en" today="2026-12-15" hasExistingTasks isDesktopRuntime cloudConfigured={false}
        cloudSignedIn={false} onComplete={onComplete} onSkip={onSkip} />);
    });
    const root = renderer!.root;
    const click = async (text: string) => act(async () => { await findButtonByText(root, text).props.onClick(); });
    await click("Next");
    expect(findButtonByText(root, "Desktop widget").props["aria-pressed"]).toBe(true);
    expect(root.findAllByType("button").filter(button => button.props["aria-pressed"])).toHaveLength(5);
    await click("Next");
    expect(findButtonByText(root, "Continue locally")).toBeUndefined();
    await click("Enter workspace");
    expect(onComplete.mock.calls[0][0]).toMatchObject({ starterTasks: [], settingsPatch: { weekStartsOn: 1, featureWidgetEnabled: true } });
  });
  it("skips setup without completing or creating sample tasks", async () => {
    const onComplete = vi.fn(), onSkip = vi.fn();
    await act(async () => {
      renderer = create(<WorkspaceSetup settings={{ ...getDefaultSettings(), language: "en" }}
        lang="en" today="2026-12-15" hasExistingTasks={false} isDesktopRuntime={false} cloudConfigured
        cloudSignedIn={false} onComplete={onComplete} onSkip={onSkip} />);
    });
    await act(async () => findButtonByText(renderer!.root, "Skip").props.onClick());
    expect(onSkip).toHaveBeenCalledOnce();
    expect(onComplete).not.toHaveBeenCalled();
  });
  it("only installs selected extensions", async () => {
    const install = vi.fn(), toggle = vi.fn();
    await applyWorkspaceSetupExtensions({ selectedModules: new Set(["pomodoro"]), isDesktopRuntime: false,
      getBundled: makeCatalogEntry, service: { install, toggle, getSnapshot: () => ({ preferences: { installed: {} } } as ExtensionSnapshot) } });
    expect(install).toHaveBeenCalledTimes(1);
    expect(toggle).toHaveBeenCalledWith("official:pomodoro", true);
    expect(buildStarterTasks("en", "2026-12-15")).toHaveLength(3);
  });
});
