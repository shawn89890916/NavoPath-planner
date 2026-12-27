import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import PostUpdateNotice, { POST_UPDATE_CLOSE_MS, POST_UPDATE_DISMISS_MS } from "./PostUpdateNotice";

vi.mock("react-dom", async importOriginal => ({
  ...await importOriginal<typeof import("react-dom")>(),
  createPortal: vi.fn(child => child),
}));
import { createPortal } from "react-dom";

let renderer: ReactTestRenderer | undefined;

function nodeText(node: ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === "string" ? child : nodeText(child)))
    .join("");
}

function setupNoticeEnvironment(points = { zh: ["后台静默下载更新，可在应用更新中查看详情"], en: ["Background updates now verify in App Updates"] }) {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.stubGlobal("window", {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    desktopApi: {
      takePostUpdateNotice: vi.fn().mockResolvedValue({
        version: "2.2.0-beta.20",
        highlights: points,
      }),
    },
  });
  vi.stubGlobal("document", {
    body: {},
    hidden: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    querySelector: () => null,
  });
}

afterEach(async () => {
  if (renderer) {
    await act(async () => {
      renderer!.unmount();
    });
  }
  renderer = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PostUpdateNotice", () => {
  it("keeps the trigger in the toolbar and portals details to body", async () => {
    setupNoticeEnvironment();
    const toolbar = { className: "df-toolbar-flow" };
    document.querySelector = vi.fn(() => toolbar) as any;
    await act(async () => { renderer = create(<PostUpdateNotice lang="en" onNavigate={vi.fn()} />); });
    const banner = renderer!.root.findByProps({ "data-post-update-banner": "true" });
    await act(async () => banner.props.onMouseEnter());
    expect(createPortal).toHaveBeenCalledWith(expect.objectContaining({ props: expect.objectContaining({ role: "dialog" }) }), document.body);
    expect(createPortal).toHaveBeenCalledWith(expect.anything(), toolbar);
  });
  it("renders a compact top-right banner with an auto-dismiss progress bar", async () => {
    setupNoticeEnvironment();
    await act(async () => {
      renderer = create(<PostUpdateNotice lang="zh" compactLayout onNavigate={vi.fn()} />);
    });

    const banner = renderer!.root.findByProps({ "data-post-update-banner": "true" });
    expect(nodeText(banner)).toContain("已更新至 2.2.0 Beta 20");
    expect(renderer!.root.findAllByProps({ role: "dialog" })).toHaveLength(0);

    const progressFill = renderer!.root.findByProps({ className: "df-post-update-progress-fill" });
    expect(progressFill.props["data-paused"]).toBeUndefined();

    await act(async () => {
      vi.advanceTimersByTime(POST_UPDATE_DISMISS_MS);
    });
    expect(renderer!.root.findByProps({ "data-post-update-banner": "true" }).props["data-closing"]).toBe("true");

    await act(async () => {
      vi.advanceTimersByTime(POST_UPDATE_CLOSE_MS);
    });
    expect(renderer!.toJSON()).toBeNull();
  });

  it("shows details, resets and pauses the progress bar on hover, and restarts countdown on leave", async () => {
    setupNoticeEnvironment();
    await act(async () => {
      renderer = create(<PostUpdateNotice lang="zh" compactLayout onNavigate={vi.fn()} />);
    });

    await act(async () => {
      vi.advanceTimersByTime(POST_UPDATE_DISMISS_MS - 1000);
    });
    expect(renderer!.toJSON()).not.toBeNull();

    // Hovering opens details and pauses/resets the progress bar
    await act(async () => {
      renderer!.root.findByProps({ "data-post-update-banner": "true" }).props.onMouseEnter();
    });
    expect(renderer!.root.findAllByProps({ role: "dialog" })).toHaveLength(1);
    const pausedFill = renderer!.root.findByProps({ className: "df-post-update-progress-fill" });
    expect(pausedFill.props["data-paused"]).toBe("true");
    expect(nodeText(renderer!.root.findByProps({ role: "dialog" }))).toContain("更新完成");

    // Stays visible while hovered even far beyond the auto-dismiss duration
    await act(async () => {
      vi.advanceTimersByTime(POST_UPDATE_DISMISS_MS * 3);
    });
    expect(renderer!.toJSON()).not.toBeNull();

    // Leaving resets to a fresh full countdown
    await act(async () => {
      renderer!.root.findByProps({ "data-post-update-banner": "true" }).props.onMouseLeave();
    });
    expect(renderer!.root.findAllByProps({ role: "dialog" })).toHaveLength(0);
    expect(renderer!.root.findByProps({ className: "df-post-update-progress-fill" }).props["data-paused"]).toBeUndefined();

    await act(async () => {
      vi.advanceTimersByTime(POST_UPDATE_DISMISS_MS - 500);
    });
    expect(renderer!.toJSON()).not.toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(renderer!.root.findByProps({ "data-post-update-banner": "true" }).props["data-closing"]).toBe("true");

    await act(async () => {
      vi.advanceTimersByTime(POST_UPDATE_CLOSE_MS);
    });
    expect(renderer!.toJSON()).toBeNull();
  });

  it("navigates from highlight links and supports Escape/close dismissal", async () => {
    setupNoticeEnvironment();
    const onNavigate = vi.fn();
    await act(async () => {
      renderer = create(<PostUpdateNotice lang="zh" compactLayout onNavigate={onNavigate} />);
    });

    await act(async () => {
      renderer!.root.findByProps({ "data-post-update-banner": "true" }).props.onMouseEnter();
    });
    const highlightLink = renderer!.root.findByProps({ className: "df-update-highlight-link" });
    await act(async () => {
      highlightLink.props.onClick();
    });
    expect(onNavigate).toHaveBeenCalledWith({ category: "general", anchor: "updates" });
    expect(renderer!.toJSON()).toBeNull();

    // Re-mount to verify Escape dismissal
    await act(async () => {
      renderer!.unmount();
      renderer = create(<PostUpdateNotice lang="en" compactLayout onNavigate={onNavigate} />);
    });
    const stopPropagation = vi.fn();
    await act(async () => {
      renderer!.root.findByProps({ "data-post-update-banner": "true" }).props.onKeyDown({
        key: "Escape",
        stopPropagation,
      });
    });
    expect(stopPropagation).toHaveBeenCalled();
    expect(renderer!.toJSON()).toBeNull();
  });
});
