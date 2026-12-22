import { expect, it, vi } from "vitest";
import { requestConnection } from "./connectionsApi";
import { publishedDesktopCloud } from "./desktopCloudConfig";

it("blocks an old preview after the active session changes", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  try {
    const auth = { getSession: async () => ({ data: { session: { user: { id: "new" } } } }) };
    await expect(requestConnection({ action: "exportConfirm", expectedOwner: "old" }, "new",
      { auth } as unknown as Parameters<typeof requestConnection>[2], publishedDesktopCloud.origin))
      .rejects.toThrow("Cloud account required");
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});
