export const DESKTOP_DOWNLOAD_URL = "https://github.com/shawn89890916/NavoPath-planner/releases/latest/download/NavoPath-Setup.exe";
export const DESKTOP_RELEASES_PAGE_URL = "https://github.com/shawn89890916/NavoPath-planner/releases";
export const DESKTOP_RELEASES_URL = "https://navopath.com/changelog";

export function isMacBrowser(): boolean {
  return typeof navigator !== "undefined" && /Mac|Macintosh/i.test(navigator.userAgent || "");
}
