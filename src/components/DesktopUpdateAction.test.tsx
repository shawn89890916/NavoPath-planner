import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DesktopUpdateState } from "../types";
import DesktopUpdateAction from "./DesktopUpdateAction";

let renderer: ReactTestRenderer | undefined;

function nodeText(node: ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === "string" ? child : nodeText(child)))
    .join("");
}

function makeState(patch: Partial<DesktopUpdateState>): DesktopUpdateState {
  return {
    status: "idle",
    currentVersion: "2.2.0-beta.19",
    availableVersion: "",
    progress: 0,
    message: "",
    ...patch,
  };
}

afterEach(async () => {
  if (renderer) {
    await act(async () => {
      renderer!.unmount();
    });
  }
  renderer = undefined;
  vi.unstubAllGlobals();
});

describe("DesktopUpdateAction", () => {
  it("renders Update & restart when available, shows live progress while downloading, invokes installUpdate, and can be dismissed per version", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    let listener: ((state: DesktopUpdateState) => void) | undefined;
    const installUpdate = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("window", {
      desktopApi: {
        getUpdateState: async () => makeState({ status: "downloading", availableVersion: "2.2.0-beta.20", progress: 65 }),
        onUpdateState: (cb: (state: DesktopUpdateState) => void) => {
          listener = cb;
          return () => { listener = undefined; };
        },
        installUpdate,
      },
    });

    await act(async () => {
      renderer = create(<DesktopUpdateAction lang="zh" />);
    });
    const downloadingBtn = renderer!.root.findByProps({ "data-desktop-update-action": "true" });
    expect(nodeText(downloadingBtn)).toContain("正在更新 65%");
    expect(downloadingBtn.props.disabled).toBe(true);
    expect(renderer!.root.findAllByProps({ "data-desktop-update-close": "true" })).toHaveLength(0);

    for (const status of ["idle", "checking", "current", "error"] as const) {
      await act(async () => {
        listener?.(makeState({ status }));
      });
      expect(renderer!.toJSON()).toBeNull();
    }

    await act(async () => {
      listener?.(makeState({ status: "available", availableVersion: "2.2.0-beta.20", progress: 0 }));
    });

    const button = renderer!.root.findByProps({ "data-desktop-update-action": "true" });
    expect(nodeText(button)).toContain("更新并重启");
    expect(button.props["data-tooltip"]).toContain("2.2.0 Beta 20");
    // Label appears before the right-pointing arrow icon
    expect(button.children.map((child: any) => child.type)).toEqual(["span", expect.any(Function)]);

    await act(async () => {
      await button.props.onClick();
    });
    expect(installUpdate).toHaveBeenCalledTimes(1);
    expect(button.props.disabled).toBe(true);

    // Dismissing hides the pill for the current version, while a newer version re-surfaces it
    const closeBtn = renderer!.root.findByProps({ "data-desktop-update-close": "true" });
    await act(async () => {
      closeBtn.props.onClick();
    });
    expect(renderer!.toJSON()).toBeNull();

    await act(async () => {
      listener?.(makeState({ status: "available", availableVersion: "2.2.0-beta.21", progress: 0 }));
    });
    expect(renderer!.root.findByProps({ "data-desktop-update-action": "true" }).props["data-tooltip"]).toContain("2.2.0 Beta 21");
  });

  it("offers manual download action on macOS with hover instructions and dismiss button", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const installUpdate = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("window", {
      desktopApi: {
        getUpdateState: async () => makeState({
          status: "available",
          availableVersion: "2.2.0-beta.20",
          manualDownload: true,
        }),
        onUpdateState: () => () => {},
        installUpdate,
      },
    });

    await act(async () => {
      renderer = create(<DesktopUpdateAction lang="zh" />);
    });

    const wrap = renderer!.root.findByProps({ "data-desktop-update-wrap": "true" });
    const button = renderer!.root.findByProps({ "data-desktop-update-action": "true" });
    expect(nodeText(button)).toContain("下载更新");
    expect(renderer!.root.findAllByProps({ role: "region" })).toHaveLength(0);

    await act(async () => {
      wrap.props.onMouseEnter();
    });
    const guide = renderer!.root.findByProps({ role: "region" });
    expect(nodeText(guide)).toContain("macOS 更新方式");
    expect(nodeText(guide)).toContain(".dmg");
    expect(nodeText(guide)).toContain("应用程序");

    await act(async () => {
      wrap.props.onMouseLeave();
    });
    expect(renderer!.root.findAllByProps({ role: "region" })).toHaveLength(0);

    await act(async () => {
      await button.props.onClick();
    });
    expect(installUpdate).toHaveBeenCalledTimes(1);
    expect(button.props.disabled).toBe(false);

    await act(async () => {
      renderer!.root.findByProps({ "data-desktop-update-close": "true" }).props.onClick();
    });
    expect(renderer!.toJSON()).toBeNull();
  });
});
