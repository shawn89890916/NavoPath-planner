import { afterEach, describe, expect, it, vi } from "vitest";
import { showWorkspaceSystemNotification } from "./proactiveAssistant";

afterEach(() => vi.unstubAllGlobals());

describe("workspace system notifications", () => {
  it("supplies the bundled NavoPath icon without changing user permissions", () => {
    const show = vi.fn();
    vi.stubGlobal("Notification", class {
      static permission = "granted";
      constructor(title: string, options: NotificationOptions) { show(title, options); }
    });
    expect(showWorkspaceSystemNotification({ title: "补记一段时间", body: "检查日程" })).toBe(true);
    expect(show).toHaveBeenCalledWith("补记一段时间", {
      body: "检查日程", icon: `${import.meta.env.BASE_URL}navopath-icon.png`,
    });
  });

  it("does not deliver or request a notification when permissions are not granted", () => {
    const requestPermission = vi.fn();
    vi.stubGlobal("Notification", { permission: "denied", requestPermission });
    expect(showWorkspaceSystemNotification({ title: "Reminder", body: "Open schedule" })).toBe(false);
    expect(requestPermission).not.toHaveBeenCalled();
  });
});
