import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DailyIntentTabs } from "./DailyIntentTabs";
import { intentDate, intents, intentTarget, watchLocalClock } from "../utils/dailyIntent";

it("uses the same destinations for the selected entry, buttons and drop hit testing", () => {
  const onSelect = vi.fn();
  const tabs = DailyIntentTabs({ lang: "en", active: "tomorrow", target: "later", onSelect });
  const markup = renderToStaticMarkup(tabs);
  expect(markup).toContain('aria-pressed="true" data-intent="tomorrow"');
  expect(markup).toContain('data-intent="later" data-drop-target="true"');
  const buttons = tabs.props.children;
  for (const [index, intent] of intents.entries()) {
    const button = buttons[index].props;
    button.onClick();
    const child = { closest: () => ({ dataset: { intent: button["data-intent"] } }) } as unknown as Element;
    expect(intentTarget(child)).toBe(intent);
    expect(onSelect).toHaveBeenLastCalledWith(intent);
    expect(intentDate(intent, "2026-03-08")).toBe(["2026-03-08", "2026-03-09", undefined][index]);
  }
  expect(intentTarget(null)).toBeUndefined();
});

it("updates at midnight and on wake, and removes listeners on unmount", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59));
    const win = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", new EventTarget());
    const refresh = vi.fn();
    const dispose = watchLocalClock(refresh);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(refresh).toHaveBeenLastCalledWith(+new Date(2027, 0, 1));
    vi.setSystemTime(new Date(2027, 0, 5, 11));
    win.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("pageshow"));
    expect(refresh).toHaveBeenCalledTimes(5);
    expect(refresh).toHaveBeenLastCalledWith(+new Date(2027, 0, 5, 11));
    dispose();
    win.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(60000);
    expect(refresh).toHaveBeenCalledTimes(5);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
