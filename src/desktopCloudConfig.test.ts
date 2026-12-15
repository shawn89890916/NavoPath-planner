import { describe, expect, it } from "vitest";
import { cloudEmailCallback, nativeCloudCredentials, publishedDesktopCloud } from "./desktopCloudConfig";

describe("desktop cloud cutover", () => {
  it("uses the public new project only in packaged desktop", () => {
    expect(nativeCloudCredentials(true, true)).toBe(publishedDesktopCloud);
    expect(nativeCloudCredentials(false, true)).toBeNull();
    expect(nativeCloudCredentials(true, false)).toBeNull();
    expect(publishedDesktopCloud.publishableKey).toMatch(/^sb_publishable_/);
  });

  it("returns native confirmation and recovery to the new production app", () => {
    const page = new URL("file:///n/app/index.html");
    expect(cloudEmailCallback(page, publishedDesktopCloud.origin, true, "1")).toBe("https://app.navopath.com/app?auth_callback=1");
    expect(cloudEmailCallback(page, publishedDesktopCloud.origin, true, "recovery")).toBe("https://app.navopath.com/app?auth_callback=recovery");
  });

  it("preserves origin for web and sends legacy desktop to the main site", () => {
    const legacy = "https://legacy.supabase.co";
    expect(cloudEmailCallback(new URL("https://navopath.com/app"), publishedDesktopCloud.origin, false, "1"))
      .toBe("https://navopath.com/app?auth_callback=1");
    expect(cloudEmailCallback(new URL("file:///n/app/index.html"), legacy, true, "recovery"))
      .toBe("https://navopath.com/app?auth_callback=recovery");
  });
});
