import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { PlatformAnnouncement } from "./PlatformAnnouncement";
let view: ReactTestRenderer;
afterEach(async () => {
  await act(async () => view?.unmount());
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function transport(revision = "v1", endsAt: string | null = null) {
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "public");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const store = new Map<string,string>();
  vi.stubGlobal("localStorage", { getItem: store.get.bind(store), setItem: store.set.bind(store) });
  const response = () => ({ revision, endsAt, zh: "计划维护", en: "Maintenance", severity: "warning" });
  const fetch = vi.fn(async () => ({ ok: true, json: async () => response() }));
  vi.stubGlobal("fetch", fetch);
  return { fetch, store, publish(value: string) { revision = value; } };
}
it("targets desktop, persists dismissal, and displays a later publication", async () => {
  const t = transport();
  const mount = async () => act(async () => { view = create(<PlatformAnnouncement lang="zh" desktop />); });
  await mount();
  expect(JSON.stringify(view.toJSON())).toContain("计划维护");
  expect(t.fetch.mock.calls.length).toBe(1);
  expect(t.fetch).toHaveBeenCalledWith(expect.stringContaining("p_platform=desktop"), expect.anything());
  await act(async () => view.root.findByType("button").props.onClick());
  expect(view.toJSON()).toBeNull();
  expect(t.store.get("navopath.dismissedAnnouncement.desktop")).toBe("v1");
  await act(async () => view.unmount());
  await mount();
  expect(view.toJSON()).toBeNull();
  t.publish("v2");
  await act(async () => view.unmount());
  await mount();
  expect(JSON.stringify(view.toJSON())).toContain("计划维护");
});
it("does not display the expired result", async () => {
  transport("v1", "2000-01-01T00:00:00Z");
  await act(async () => { view = create(<PlatformAnnouncement lang="en" desktop={false} />); });
  expect(view.toJSON()).toBeNull();
});