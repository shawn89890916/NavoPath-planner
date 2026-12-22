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
  vi.stubEnv("VITE_SUPABASE_URL", "https://qplymrkgsnaaamxggwxw.supabase.co");
  vi.stubEnv("VITE_NAVO_ANNOUNCEMENT_URL", "https://qbfqiruwgyaxbzdyshdf.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "general-cloud-key");
  vi.stubEnv("VITE_NAVO_ANNOUNCEMENT_PUBLIC_KEY", "sb_publishable_fixture");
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
  expect(t.fetch).toHaveBeenCalledWith("https://qbfqiruwgyaxbzdyshdf.supabase.co/rest/v1/rpc/active_navopath_announcement?p_platform=desktop", expect.anything());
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
it("does not request desktop announcements with general cloud credentials", async () => {
  const t = transport();
  vi.stubEnv("VITE_NAVO_ANNOUNCEMENT_PUBLIC_KEY", "");
  vi.stubEnv("VITE_NAVO_ANNOUNCEMENT_URL", "");
  vi.stubEnv("VITE_SUPABASE_URL", "https://qbfqiruwgyaxbzdyshdf.supabase.co");
  await act(async () => { view = create(<PlatformAnnouncement lang="en" desktop />); });
  expect(t.fetch).not.toHaveBeenCalled();
});
it("does not attach the public key to an unexpected origin", async () => {
  const t = transport();
  vi.stubEnv("VITE_NAVO_ANNOUNCEMENT_URL", "https://qplymrkgsnaaamxggwxw.supabase.co");
  await act(async () => { view = create(<PlatformAnnouncement lang="en" desktop />); });
  expect(t.fetch).not.toHaveBeenCalled();
});it("applies cloud dismissal only to its owner and keeps the original text", async () => {
  transport();
  const save = vi.fn();
  await act(async () => { view = create(<PlatformAnnouncement owner="a" lang="zh" desktop save={save}/>); });
  await act(async () => view.root.findByType("button").props.onClick());
  expect(save.mock.calls[0][0].dismissedAnnouncements[0]).toEqual(expect.objectContaining({revision:"v1",zh:"计划维护"}));
  await act(async () => view.update(<PlatformAnnouncement key="b" owner="b" lang="zh" desktop />));
  expect(JSON.stringify(view.toJSON())).toContain("计划维护");
  await act(async () => view.update(<PlatformAnnouncement key="a" owner="a" lang="zh" desktop history={save.mock.calls[0][0].dismissedAnnouncements}/>));
  expect(view.toJSON()).toBeNull();
});

it("hides a dismissal shared from another workspace without leaking to another account",async()=>{
  const {setNoticeClient}=await import("./noticeHistory");
  const rows = [{revision:"v1",zh:"计划维护",en:"Maintenance"}];
  setNoticeClient({from:()=>({select:()=>({eq:(_:string,uid:string)=>({
    order:async()=>({data:uid==="a"?rows:[],error:null}),
  })})})} as any);
  try {
    transport();
    await act(async()=>{view=create(<PlatformAnnouncement owner="a" lang="zh" desktop/>)});
    expect(view.toJSON()).toBeNull();
    await act(async()=>view.update(<PlatformAnnouncement key="b" owner="b" lang="zh" desktop/>));
    expect(JSON.stringify(view.toJSON())).toContain("计划维护");
  } finally {setNoticeClient(undefined)}
});
