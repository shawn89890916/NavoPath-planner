import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DESKTOP_DOWNLOAD_URL, DESKTOP_RELEASES_PAGE_URL } from "../downloads";
import { WEB_DOWNLOAD_CTA_DISMISSED_KEY, WebDownloadCta } from "./WebDownloadCta";

let renderer: ReactTestRenderer | undefined;

function createStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
  };
}

function nodeText(node: ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === "string" ? child : nodeText(child)))
    .join("");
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

describe("WebDownloadCta", () => {
  it("renders a white pill download link on Windows/generic web and persists dismiss", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const storage = createStorage();
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", { protocol: "https:" });
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    vi.stubGlobal("localStorage", storage);

    await act(async () => {
      renderer = create(<WebDownloadCta lang="zh" />);
    });

    const root = renderer!.root;
    const link = root.findByType("a");
    expect(link.props.href).toBe(DESKTOP_DOWNLOAD_URL);
    expect(nodeText(link)).toContain("下载桌面端");

    const closeBtn = root.findByType("button");
    await act(async () => {
      closeBtn.props.onClick();
    });

    expect(storage.setItem).toHaveBeenCalledWith(WEB_DOWNLOAD_CTA_DISMISSED_KEY, "1");
    expect(renderer!.toJSON()).toBeNull();
  });

  it("links to macOS releases page on Mac browsers", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", { protocol: "https:" });
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)" });
    vi.stubGlobal("localStorage", createStorage());

    await act(async () => {
      renderer = create(<WebDownloadCta lang="en" />);
    });

    const root = renderer!.root;
    const link = root.findByType("a");
    expect(link.props.href).toBe(DESKTOP_RELEASES_PAGE_URL);
    expect(nodeText(link)).toContain("Download");
  });

  it("stays hidden when already dismissed or running inside desktop/Capacitor", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("window", {});
    vi.stubGlobal("location", { protocol: "https:" });
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0" });
    vi.stubGlobal("localStorage", createStorage({ [WEB_DOWNLOAD_CTA_DISMISSED_KEY]: "1" }));

    await act(async () => {
      renderer = create(<WebDownloadCta lang="zh" />);
    });
    expect(renderer!.toJSON()).toBeNull();

    // Desktop runtime
    await act(async () => {
      renderer!.unmount();
    });
    vi.stubGlobal("window", { desktopApi: { isDesktop: () => true } });
    vi.stubGlobal("localStorage", createStorage());

    await act(async () => {
      renderer = create(<WebDownloadCta lang="zh" />);
    });
    expect(renderer!.toJSON()).toBeNull();

    // Native Capacitor runtime
    await act(async () => {
      renderer!.unmount();
    });
    vi.stubGlobal("window", { Capacitor: { isNativePlatform: () => true } });

    await act(async () => {
      renderer = create(<WebDownloadCta lang="zh" />);
    });
    expect(renderer!.toJSON()).toBeNull();
  });
});
