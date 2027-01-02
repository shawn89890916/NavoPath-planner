import { useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDefaultSettings } from "../defaultSettings";
import { SettingsSearchScope } from "../components/SettingsControls";
import { GeneralSettings } from "./GeneralSettings";
import { AppearanceSettings } from "./AppearanceSettings";
import { extensionService } from "../extensions/service";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

describe("Live interactive settings search", () => {
  it("passes through enclosing Help disclosure when searching shortcuts and expands shortcuts in place", async () => {
    vi.stubGlobal("window", Object.assign(new EventTarget(), {
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    }));

    function Harness() {
      const [shortcutsOpen, setShortcutsOpen] = useState(false);
      return (
        <SettingsSearchScope anchors={new Set(["shortcuts"])} query="快捷键">
          <GeneralSettings
            lang="zh"
            settings={getDefaultSettings()}
            onSave={vi.fn()}
            isDesktopRuntime={false}
            openNotifications={vi.fn()}
            navigateSettings={vi.fn()}
            onRestartOnboarding={vi.fn()}
            shortcutsOpen={shortcutsOpen}
            setShortcutsOpen={setShortcutsOpen}
          />
        </SettingsSearchScope>
      );
    }

    await act(async () => { renderer = create(<Harness />); });

    const helpDisclosure = renderer!.root.findByProps({ "data-settings-anchor": "general-help" });
    expect(helpDisclosure.props["data-search-passthrough"]).toBe("true");
    const helpPanel = helpDisclosure.find((node) => node.type === "div" && node.props.className === "df-settings-disclosure-panel");
    expect(helpPanel.props.inert).toBe(false);

    const shortcutsDisclosure = renderer!.root.findByProps({ "data-settings-anchor": "shortcuts" });
    expect(shortcutsDisclosure.props["data-search-match"]).toBe("true");
    const shortcutsToggle = shortcutsDisclosure.findByProps({ className: "df-settings-disclosure-toggle" });
    expect(shortcutsToggle.findByType("mark").children).toEqual(["快捷键"]);
    expect(shortcutsToggle.props["aria-expanded"]).toBe(false);

    await act(async () => shortcutsToggle.props.onClick());
    expect(shortcutsToggle.props["aria-expanded"]).toBe(true);
  });

  it("opens collapsed Notifications disclosure as passthrough so matched toggles work directly", async () => {
    vi.stubGlobal("window", Object.assign(new EventTarget(), {
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    }));
    const onSave = vi.fn();
    await act(async () => {
      renderer = create(
        <SettingsSearchScope anchors={new Set(["notification-badge", "task-start-reminders"])}>
          <GeneralSettings
            lang="zh"
            settings={getDefaultSettings()}
            onSave={onSave}
            isDesktopRuntime={false}
            openNotifications={vi.fn()}
            navigateSettings={vi.fn()}
            onRestartOnboarding={vi.fn()}
            shortcutsOpen={false}
            setShortcutsOpen={vi.fn()}
          />
        </SettingsSearchScope>,
      );
    });

    const notifications = renderer!.root.findByProps({ "data-settings-anchor": "general-notifications" });
    expect(notifications.props["data-search-passthrough"]).toBe("true");
    const panel = notifications.find((node) => node.type === "div" && node.props.className === "df-settings-disclosure-panel");
    expect(panel.props.inert).toBe(false);

    const badgeRow = notifications.findByProps({ "data-settings-anchor": "notification-badge" });
    expect(badgeRow.props["data-search-match"]).toBe("true");
    const badgeToggle = badgeRow.findByProps({ role: "switch" });
    await act(async () => badgeToggle.props.onClick());
    expect(onSave).toHaveBeenCalledWith({ showInAppNotificationBadge: false });

    const reminderRow = notifications.findByProps({ "data-settings-anchor": "task-start-reminders" });
    expect(reminderRow.props["data-search-match"]).toBe("true");
    const reminderToggle = reminderRow.findByProps({ role: "switch" });
    await act(async () => reminderToggle.props.onClick());
    expect(onSave).toHaveBeenCalledWith({ taskStartRemindersEnabled: false });
  });

  it("renders AppearanceSettings corner radius without TDZ errors and highlights keywords and match basis", async () => {
    vi.stubGlobal("window", Object.assign(new EventTarget(), {
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    }));
    await act(async () => {
      renderer = create(
        <SettingsSearchScope anchors={new Set(["corner-radius"])} query="圆角">
          <AppearanceSettings
            lang="zh"
            settings={getDefaultSettings()}
            onSave={vi.fn()}
            extensionSnapshot={extensionService.getSnapshot()}
            effectiveTheme="light"
            selectedAccent=""
            saveAccent={vi.fn()}
          />
        </SettingsSearchScope>,
      );
    });
    const row = renderer!.root.findByProps({ "data-settings-anchor": "corner-radius" });
    expect(row.props["data-search-match"]).toBe("true");
    expect(row.findByType("mark").children).toEqual(["圆角"]);

    await act(async () => {
      renderer!.update(
        <SettingsSearchScope
          anchors={new Set(["shortcuts"])}
          query="hotkeys"
          matchBasis={new Map([["shortcuts", "hotkeys"]])}
        >
          <GeneralSettings
            lang="zh"
            settings={getDefaultSettings()}
            onSave={vi.fn()}
            isDesktopRuntime={false}
            openNotifications={vi.fn()}
            navigateSettings={vi.fn()}
            onRestartOnboarding={vi.fn()}
            shortcutsOpen={false}
            setShortcutsOpen={vi.fn()}
          />
        </SettingsSearchScope>,
      );
    });
    const shortcuts = renderer!.root.findByProps({ "data-settings-anchor": "shortcuts" });
    const basis = shortcuts.findByProps({ className: "df-settings-match-basis" });
    expect(basis.findByType("mark").children).toEqual(["hotkeys"]);
  });
});
