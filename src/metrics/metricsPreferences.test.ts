import { describe, it, expect } from "vitest";
import { normalizeSavedViews, savedViewRoute } from "./savedViews";
import { resolveEngagementPreference } from "./engagementPreference";
import { engagementFor, explicitEngagement } from "../utils/engagement";
import type { Task } from "../types";

describe("compatibility", () => {
  it("retains the v1 allocation configuration and opens it in Time Distribution", () => {
    const oldView = { id: "fav", name: "By project", view: "allocation", chart: "trend",
      query: { range: "lastWeek", group: "project", display: "taskCount", habit: "exclude", completion: "all",
        projects: ["alpha"], customStart: "", customEnd: "" } };
    const [saved] = normalizeSavedViews([oldView]);
    expect(saved).toMatchObject(oldView);
    expect(savedViewRoute(saved)).toEqual({ view: "time", chart: "distribution" });
    expect(normalizeSavedViews([{ ...saved, ...savedViewRoute(saved) }])[0].chart).toBe("distribution");
  });
  it("keeps explicit legacy preferences, defaults fresh installs off, and respects later choices", () => {
    const legacy = { featureEngagementEnabled: true, extensions: { installed: { "official:engagement": { enabled: false } } } };
    expect(resolveEngagementPreference({})).toBe(false);
    expect(resolveEngagementPreference({ featureEngagementEnabled: true })).toBe(true);
    expect(resolveEngagementPreference(legacy)).toBe(false);
    expect(resolveEngagementPreference({ extensions: { installed: { "official:engagement": { enabled: true } } } })).toBe(true);
    expect(resolveEngagementPreference({ ...legacy, extensions: { removed: { "official:engagement": "2026-12-17" } } })).toBe(false);
    expect(resolveEngagementPreference({...legacy,coreEngagementEnabled:true})).toBe(true);
  });
  it("keeps the normal 80% placeholder only in UI and counts an explicit 80%", () => {
    expect(engagementFor({} as Task)).toBe(80);
    expect(explicitEngagement(undefined)).toBeUndefined();
    expect(explicitEngagement(80)).toBe(80);
  });
});
