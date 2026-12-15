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
});
