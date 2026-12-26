import { expect, it, vi } from "vitest";
import { requestConnection, reviewTaskSplit } from "./connectionsApi";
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

it("checks the split owner and space before dispatch and after the response", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ undone: true }));
  vi.stubGlobal("fetch", fetch);
  try {
    const auth = { getSession: async () => ({ data: { session: { user: { id: "owner" }, access_token: "fixture" } } }) };
    const client = { auth } as unknown as Parameters<typeof reviewTaskSplit>[0];
    const request = { workspaceId: "default", changeSetId: "change" };
    const origin = "https://connect.example.test";
    await expect(reviewTaskSplit(client, "other", request, origin, () => true)).rejects.toThrow("Workspace changed");
    await expect(reviewTaskSplit(client, "owner", request, origin, space => space !== "")).rejects.toThrow("Workspace changed");
    expect(fetch).not.toHaveBeenCalled();
    const current = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await expect(reviewTaskSplit(client, "owner", request, origin, current)).rejects.toThrow("Workspace changed");
    expect(fetch).toHaveBeenCalledWith(origin + "/api/task-split", expect.objectContaining({
      method: "POST", redirect: "error", credentials: "omit", body: JSON.stringify(request),
    }));
  } finally { vi.unstubAllGlobals(); }
});
