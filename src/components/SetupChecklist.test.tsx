import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SetupChecklist } from "./SetupChecklist";

let renderer: ReactTestRenderer | undefined;

afterEach(async () => {
  if (renderer) {
    await act(async () => {
      renderer!.unmount();
    });
  }
  renderer = undefined;
  vi.useRealTimers();
});

function nodeText(node: ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === "string" ? child : nodeText(child)))
    .join("");
}

describe("SetupChecklist", () => {
  it("filters items by environment, tracks auto-done state, and navigates + marks done on click", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const onMarkDone = vi.fn();
    const onNavigate = vi.fn();
    const onDismiss = vi.fn();

    await act(async () => {
      renderer = create(
        <SetupChecklist
          lang="zh"
          compactLayout={false}
          doneIds={[]}
          hasAiConfigured={true}
          cloudSignedIn={false}
          cloudConfigured={true}
          isDesktopRuntime={true}
          onMarkDone={onMarkDone}
          onNavigate={onNavigate}
          onDismiss={onDismiss}
        />,
      );
    });

    const root = renderer!.root;
    const items = root.findAllByType("button").filter((btn) => btn.props.className?.includes("df-setup-checklist-item"));
    expect(items).toHaveLength(5);
    expect(items[0].props.className).toContain("is-done");
    expect(nodeText(root.findByType("header"))).toContain("1/5");

    // Click integrations item -> marks done & opens integrations settings
    await act(async () => {
      items[1].props.onClick();
    });
    expect(onMarkDone).toHaveBeenCalledWith("integrations");
    expect(onNavigate).toHaveBeenCalledWith({ category: "integrations", anchor: "calendar-feed" });

    // Collapse to pill and dismiss permanently
    await act(async () => {
      root.findByProps({ "aria-label": "收起配置清单" }).props.onClick();
    });
    expect(nodeText(root.findByProps({ className: "df-setup-checklist-pill" }))).toContain("继续配置 · 1/5");

    await act(async () => {
      root.findByProps({ "aria-label": "永久关闭配置清单" }).props.onClick();
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("hides account and desktop-widget when signed-in on web, defaults collapsed on compact, and auto-dismisses when all done", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    const onDismiss = vi.fn();

    await act(async () => {
      renderer = create(
        <SetupChecklist
          lang="en"
          compactLayout={true}
          doneIds={["integrations", "plugins"]}
          hasAiConfigured={true}
          cloudSignedIn={true}
          cloudConfigured={true}
          isDesktopRuntime={false}
          onMarkDone={vi.fn()}
          onNavigate={vi.fn()}
          onDismiss={onDismiss}
        />,
      );
    });

    const root = renderer!.root;
    // Compact layout defaults collapsed
    const pill = root.findByProps({ className: "df-setup-checklist-pill" });
    expect(nodeText(pill)).toContain("Setup · 3/3");

    // Expand to inspect completion state
    await act(async () => {
      pill.props.onClick();
    });
    expect(nodeText(root.findByProps({ role: "status" }))).toContain("All recommended setup items are complete.");

    act(() => {
      vi.advanceTimersByTime(1250);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("treats live-detected items (ai, account) as live-only and does not mark them done on click", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const onMarkDone = vi.fn();
    const onNavigate = vi.fn();

    await act(async () => {
      renderer = create(
        <SetupChecklist
          lang="zh"
          compactLayout={false}
          doneIds={["ai", "account"]}
          hasAiConfigured={false}
          cloudSignedIn={false}
          cloudConfigured={true}
          isDesktopRuntime={false}
          onMarkDone={onMarkDone}
          onNavigate={onNavigate}
          onDismiss={vi.fn()}
        />,
      );
    });

    const root = renderer!.root;
    const items = root.findAllByType("button").filter((btn) => btn.props.className?.includes("df-setup-checklist-item"));
    // ai (index 0) and account (index 2) remain un-done despite stale doneIds
    expect(items[0].props.className).not.toContain("is-done");
    expect(items[2].props.className).not.toContain("is-done");
    expect(nodeText(root.findByType("header"))).toContain("0/4");

    await act(async () => {
      items[0].props.onClick();
    });
    expect(onMarkDone).not.toHaveBeenCalled();
    expect(onNavigate).toHaveBeenCalledWith({ category: "plugins", pluginOwner: "official:navo-ai", anchor: "ai-provider" });

    await act(async () => {
      items[2].props.onClick();
    });
    expect(onMarkDone).not.toHaveBeenCalled();
    expect(onNavigate).toHaveBeenCalledWith({ category: "account-data", anchor: "account" });
  });
});
