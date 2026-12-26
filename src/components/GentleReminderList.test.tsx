import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GentleReminderList } from "./GentleReminderList";
import { GentleSettings } from "../settings/GeneralSettings";
import { createMemoryStorage } from "../workspaceEnvironment";
import type { PlannerData } from "../types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const storage = createMemoryStorage();
const onTask = vi.fn();
const onProject = vi.fn();
const data = {
  tasks: [{ id: "t", title: "Write", dueDate: "2026-12-01" }, { id: "b", title: "Draft", projectId: "p" }],
  projects: [{ id: "p", title: "Book", phase: "active" }],
  timeEntries: [{ taskId: "b", startAt: "2026-10-01T09:00:00", endAt: "2026-10-01T10:00:00", durationMinutes: 60 }],
} as PlannerData;
let tree: ReactTestRenderer;
function view(scope: string, lang: "zh" | "en" = "en") {
  const context = { scope, onTask, onProject };
  return <>
    <GentleSettings lang={lang} scope={scope} />
    <GentleReminderList key={scope} lang={lang} data={data} context={context} />
  </>;
}
function click(label: string) {
  const button = tree.root.findAllByType("button").find(b => b.props["aria-label"] === label || b.children.includes(label));
  expect(button, label).toBeDefined();
  act(() => button!.props.onClick());
}
const titles = () => tree.root.findAllByType("article").map(row => row.findByType("strong").children[0]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T10:00:00"));
  storage.clear();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage: storage }));
  vi.stubGlobal("document", new EventTarget());
  act(() => { tree = create(view("cloud:user:space")); });
});
afterEach(() => {
  act(() => tree.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("local reminder controls", () => {
  it("opens the correct item without rewriting data and supports undo and expiry", () => {
    const before = structuredClone(data);
    click("View");
    expect(onTask).toHaveBeenCalledWith(data.tasks[0]);
    click("In 4 hours");
    expect(titles()).toEqual(["Book"]);
    click("View");
    expect(onProject).toHaveBeenCalledWith(data.projects[0]);
    act(() => { vi.advanceTimersByTime(4 * 3600_000); });
    expect(titles()).toEqual(["Write", "Book"]);
    click("Ignore");
    expect(titles()).toEqual(["Book"]);
    click("Undo hide");
    expect(titles()).toEqual(["Write", "Book"]);
    expect(data).toEqual(before);
  });

  it("persists by account and workspace across remounts, including offline and device scopes", () => {
    click("Ignore");
    click("No time or completion logged for 14+ days");
    expect(titles()).toEqual([]);
    for (const scope of ["cloud:user:other", "cloud:other:space", "local:offline:user:space", "local:device"]) {
      act(() => tree.update(view(scope, "zh")));
      expect(titles()).toEqual(["Write", "Book"]);
      click("本地轻提醒");
      expect(titles()).toEqual([]);
      expect(tree.root.findAllByProps({ role: "switch" }).slice(1).every(b => b.props.disabled)).toBe(true);
    }
    act(() => tree.update(view("cloud:user:space")));
    expect(titles()).toEqual([]);
    click("Restore all");
    expect(titles()).toEqual(["Write"]);
    click("No time or completion logged for 14+ days");
    expect(titles()).toEqual(["Write", "Book"]);
  });

  it("recovers corrupt storage and keeps controls usable when writes are blocked", () => {
    storage.setItem("navopath:gentle:v1:broken", "{");
    act(() => tree.update(view("broken", "zh")));
    expect(titles()).toHaveLength(2);
    const blocked = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    try {
      click("忽略");
      expect(titles()).toEqual(["Book"]);
      click("全部恢复");
      expect(titles()).toHaveLength(2);
    } finally { blocked.mockRestore(); }
  });
});
