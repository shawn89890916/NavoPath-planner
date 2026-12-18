import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import CalDavManager from "./CalDavManager";
import { ConnectionHelp } from "./ConnectionHelp";
import { ExternalCalendarManager } from "../settings/AccountControls";
import CalendarFeedManager from "./CalendarFeedManager";

afterEach(() => vi.unstubAllGlobals());
describe("connection detail information hierarchy", () => {
  it.each(["zh", "en"] as const)("keeps the bidirectional and sign-in state visible, but not iPhone directions (%s)", lang => {
    vi.stubGlobal("window", {plannerApi:{}});
    const html=renderToStaticMarkup(<CalDavManager lang={lang} errorMessage={String}/>);
    expect(html).toContain(lang==="zh"?"日历事件双向同步":"Two-way calendar events");
    expect(html).toContain(lang==="zh"?"登录云端账户":"Sign in");
    expect(html).toContain(lang==="zh"?"iPhone 设置步骤":"iPhone setup steps");
    expect(html).not.toMatch(/ → |role="tooltip"/);
  });
  it("does not mount or announce optional details before interaction", () => {
    const html=renderToStaticMarkup(<ConnectionHelp label="Format help">Format details</ConnectionHelp>);
    expect(html).toContain('aria-expanded="false"');expect(html).not.toContain("Format details");
  });
  it("distinguishes unavailable external read-only sources from an empty list", () => {
    vi.stubGlobal("window", {plannerApi:{}});
    const html=renderToStaticMarkup(<ExternalCalendarManager lang="en"/>);
    expect(html).toContain("read-only");expect(html).toContain("Calendar service unavailable.");
    expect(html).not.toContain("No external calendars connected");
  });
  it("keeps the private-link warning at the point of issue", () => {
    vi.stubGlobal("window", {plannerApi:{listCalendarFeedTokens:()=>[],createCalendarFeedToken:()=>({}),revokeCalendarFeedToken:()=>{}}});
    const html=renderToStaticMarkup(<CalendarFeedManager lang="en" errorMessage={String}/>);
    expect(html).toContain("Read-only calendar subscription");expect(html).toContain("Keep this private link");
    expect(html).not.toContain("The feed includes");
  });
});
