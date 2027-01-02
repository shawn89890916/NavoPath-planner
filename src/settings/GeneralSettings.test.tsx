import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDefaultSettings } from "../defaultSettings";
import { GeneralSettings } from "./GeneralSettings";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

describe("GeneralSettings layout", () => {
  it("places App Updates at the top on desktop and groups all notifications into a collapsed disclosure", async () => {
    vi.stubGlobal("window", Object.assign(new EventTarget(), {
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      desktopApi: {
        getUpdateState: async () => ({ status: "current", currentVersion: "2.2.3-beta.60", availableVersion: "", progress: 0, message: "" }),
        onUpdateState: () => () => {},
        getAutomaticUpdateChecks: async () => true,
        setAutomaticUpdateChecks: async (v: boolean) => v,
        getAcceptBetaUpdates: async () => false,
        setAcceptBetaUpdates: async (v: boolean) => v,
        getAutoLaunch: async () => false,
        setAutoLaunch: async (v: boolean) => v,
      },
    }));

    const onSave = vi.fn();
    await act(async () => {
      renderer = create(
        <GeneralSettings
          lang="zh"
          settings={getDefaultSettings()}
          onSave={onSave}
          isDesktopRuntime
          gentleScope="local:device"
          onOpenNotifications={vi.fn()}
          openNotifications={vi.fn()}
          navigateSettings={vi.fn()}
          onRestartOnboarding={vi.fn()}
          shortcutsOpen={false}
          setShortcutsOpen={vi.fn()}
        />,
      );
    });

    const root = renderer!.root;
    const topNodes = root.findAll((node) =>
      node.props?.["data-settings-anchor"] === "updates" ||
      node.props?.["data-settings-anchor"] === "general-basics" ||
      node.props?.["data-settings-anchor"] === "general-notifications",
    );
    expect(topNodes.map((n) => n.props["data-settings-anchor"])).toEqual([
      "updates",
      "general-basics",
      "general-notifications",
    ]);

    const notifications = topNodes[2];
    const toggle = notifications.findByProps({ className: "df-settings-disclosure-toggle" });
    expect(toggle.props["aria-expanded"]).toBe(false);
    expect(notifications.findAllByProps({ "data-settings-anchor": "notification-badge" })).toHaveLength(1);
    expect(notifications.findAllByProps({ "data-settings-anchor": "task-start-reminders" })).toHaveLength(1);
    const lead = notifications.findByProps({ "data-settings-anchor": "task-reminder-lead" });
    const input = lead.findByType("input");
    expect(input.props.value).toBe(5);
    expect(input.props.disabled).toBe(false);
    expect(notifications.findAllByProps({ "data-settings-anchor": "notifications" })).toHaveLength(1);
    expect(notifications.findAllByProps({ "data-settings-anchor": "gentle-reminders" })).toHaveLength(1);
  });
});
