import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AutoLaunchToggle, BetaUpdatePreference, DesktopUpdateControl } from "./DesktopUpdateSettings";

let renderer: ReactTestRenderer | undefined;
afterEach(async () => { if (renderer) await act(async () => renderer!.unmount()); renderer = undefined; vi.unstubAllGlobals(); });

describe("Beta update preference", () => {
  it("uses the native device choice and saves only the acknowledged channel", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    let acknowledge!: (value: boolean) => void;
    const setter = vi.fn(() => new Promise<boolean>(resolve => { acknowledge = resolve; }));
    vi.stubGlobal("window", { desktopApi: { getAcceptBetaUpdates: async () => false, setAcceptBetaUpdates: setter } });
    const onSave = vi.fn();
    await act(async () => { renderer = create(<BetaUpdatePreference lang="en" onSave={onSave} />); });
    const toggle = () => renderer!.root.findByProps({ role: "switch" });
    expect(toggle().props["aria-checked"]).toBe(false);
    await act(async () => toggle().props.onClick());
    expect(setter).toHaveBeenCalledWith(true);
    expect(onSave).not.toHaveBeenCalled();
    expect(toggle().props.disabled).toBe(true);
    await act(async () => acknowledge(true));
    expect(toggle().props["aria-checked"]).toBe(true);
    expect(onSave).toHaveBeenCalledWith({ acceptBetaUpdates: true });
  });
  it("keeps the existing channel when native persistence fails", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("window", { desktopApi: { getAcceptBetaUpdates: async () => false, setAcceptBetaUpdates: async () => { throw new Error("Disk unavailable"); } } });
    const onSave = vi.fn();
    await act(async () => { renderer = create(<BetaUpdatePreference lang="en" onSave={onSave} />); });
    await act(async () => renderer!.root.findByProps({ role: "switch" }).props.onClick());
    expect(renderer!.root.findByProps({ role: "switch" }).props["aria-checked"]).toBe(false);
    expect(onSave).not.toHaveBeenCalled();
    expect(JSON.stringify(renderer!.toJSON())).toContain("Could not save update preferences");
  });
});


describe("Launch at startup", () => {
  it("uses the switch as its success feedback and announces only failures", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const setAutoLaunch = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(Error("Not saved"));
    vi.stubGlobal("window", { desktopApi: { getAutoLaunch: async () => false, setAutoLaunch } });
    await act(async () => { renderer = create(<AutoLaunchToggle lang="en" />); });
    const toggle = () => renderer!.root.findByProps({ role: "switch" });
    expect(renderer!.root.findAllByProps({ role: "status" })).toHaveLength(0);
    await act(async () => toggle().props.onClick());
    expect(toggle().props["aria-checked"]).toBe(true);
    expect(renderer!.root.findAllByProps({ role: "status" })).toHaveLength(0);
    await act(async () => toggle().props.onClick());
    expect(toggle().props["aria-checked"]).toBe(true);
    expect(renderer!.root.findByProps({ role: "alert" }).children).toEqual(["Could not change launch at startup. Try again."]);
  });
});

describe("DesktopUpdateControl", () => {
  it("shows explicit macOS replacement instructions when manualDownload is active", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("window", {
      desktopApi: {
        getUpdateState: async () => ({
          status: "available",
          currentVersion: "2.2.0-beta.19",
          availableVersion: "2.2.0-beta.20",
          progress: 0,
          manualDownload: true,
          message: "",
        }),
        onUpdateState: () => () => {},
        checkForUpdates: async () => ({}),
        installUpdate: async () => true,
      },
    });
    await act(async () => {
      renderer = create(<DesktopUpdateControl lang="zh" />);
    });
    const text = JSON.stringify(renderer!.toJSON());
    expect(text).toContain("macOS 更新方式");
    expect(text).toContain(".dmg");
    expect(text).toContain("下载安装包");
  });

  it("shows Update & restart when available and calls installUpdate on click", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const installUpdate = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("window", {
      desktopApi: {
        getUpdateState: async () => ({
          status: "available",
          currentVersion: "2.2.3-beta.66",
          availableVersion: "2.2.3-beta.67",
          progress: 0,
          message: "",
        }),
        onUpdateState: () => () => {},
        checkForUpdates: async () => ({}),
        installUpdate,
      },
    });
    await act(async () => {
      renderer = create(<DesktopUpdateControl lang="zh" />);
    });
    const text = JSON.stringify(renderer!.toJSON());
    expect(text).toContain("发现 2.2.3 Beta 67，点击更新并重启");
    expect(text).toContain("更新并重启");
    const actionBtn = renderer!.root.findByProps({ disabled: false, type: "button" });
    await act(async () => actionBtn.props.onClick());
    expect(installUpdate).toHaveBeenCalledTimes(1);
  });

  it("tucks update highlights into an info popover and renders release notes as a jump icon link", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("document", new EventTarget());
    const onNavigate = vi.fn();
    vi.stubGlobal("window", {
      desktopApi: {
        getUpdateState: async () => ({
          status: "current",
          currentVersion: "2.2.3-beta.60",
          availableVersion: "",
          progress: 0,
          message: "",
          currentHighlights: {
            zh: ["可在应用更新中查看详情"],
            en: ["View details in App Updates"],
          },
        }),
        onUpdateState: () => () => {},
        checkForUpdates: async () => ({}),
        installUpdate: async () => true,
      },
      setTimeout,
      clearTimeout,
      addEventListener: () => {},
      removeEventListener: () => {},
      innerWidth: 1280,
      innerHeight: 800,
    });
    await act(async () => {
      renderer = create(<DesktopUpdateControl lang="zh" onNavigate={onNavigate} />);
    });

    // Release notes link is an icon-only jump link pointing to /changelog
    const releaseLink = renderer!.root.findByProps({ "aria-label": "查看发布说明" });
    expect(releaseLink.type).toBe("a");
    expect(releaseLink.props.href).toBe("https://navopath.com/changelog");
    expect(releaseLink.props["data-tooltip"]).toBe("查看发布说明");
    expect(releaseLink.findAll((node) => typeof node.children?.[0] === "string" && node.children[0].includes("查看发布说明"))).toHaveLength(0);

    // Highlights are not visible inline before clicking the info icon
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("当前版本亮点");
    expect(JSON.stringify(renderer!.toJSON())).not.toContain("可在应用更新中查看详情");

    // Clicking the info icon opens the popover with highlights and navigable links
    const infoButton = renderer!.root.findByProps({ "aria-label": "更新说明" });
    expect(infoButton.props["aria-expanded"]).toBe(false);
    await act(async () => infoButton.props.onClick());
    expect(infoButton.props["aria-expanded"]).toBe(true);
    expect(JSON.stringify(renderer!.toJSON())).toContain("当前版本亮点");

    const navButton = renderer!.root.findByProps({ className: "df-update-highlight-link" });
    await act(async () => navButton.props.onClick());
    expect(onNavigate).toHaveBeenCalledWith({ category: "general", anchor: "updates" });
    expect(infoButton.props["aria-expanded"]).toBe(false);
  });
});
