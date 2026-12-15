import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalWorkspaceApi, emptyLocalWorkspace } from "./browserFallback";
import CloudWorkspaceDeviceNotice, { hasDevicePlansBesideEmptyCloud } from "./CloudWorkspaceDeviceNotice";
import type { PlannerData } from "./types";

const withPlans = (): PlannerData => ({
  ...emptyLocalWorkspace(),
  notes: [{ id: "device-note", content: "Local plan", createdAt: "2026-12-15T00:00:00Z", tags: [] }],
});

afterEach(() => vi.unstubAllGlobals());

describe("device plans beside an empty cloud workspace", () => {
  it("detects device plans without writing, clearing, or merging either workspace", async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => void values.set(key, value)),
      removeItem: vi.fn((key: string) => void values.delete(key)),
    };
    vi.stubGlobal("localStorage", storage);
    await createLocalWorkspaceApi(true).saveData(withPlans());
    storage.setItem.mockClear();

    const cloud = emptyLocalWorkspace();
    expect(await hasDevicePlansBesideEmptyCloud(cloud)).toBe(true);
    expect(cloud.notes).toEqual([]);

    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const openDevice = vi.fn(async () => {});
    let tree!: ReactTestRenderer;
    await act(async () => { tree = create(<CloudWorkspaceDeviceNotice cloud={cloud} lang="zh" onOpenDevice={openDevice} />); });
    expect(tree.root.findByProps({ "data-notice-kind": "device-plans" })).toBeTruthy();
    expect(openDevice).not.toHaveBeenCalled();
    await act(async () => { tree.root.findByType("button").props.onClick(); });
    expect(openDevice).toHaveBeenCalledOnce();
    act(() => tree.update(<CloudWorkspaceDeviceNotice cloud={withPlans()} lang="zh" onOpenDevice={openDevice} />));
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it("does not look at device plans when the account already has plans", async () => {
    const readDevice = vi.fn(async () => withPlans());
    expect(await hasDevicePlansBesideEmptyCloud(withPlans(), readDevice)).toBe(false);
    expect(readDevice).not.toHaveBeenCalled();
  });

  it("does not claim local plans exist when the device is empty or unreadable", async () => {
    expect(await hasDevicePlansBesideEmptyCloud(emptyLocalWorkspace(), async () => emptyLocalWorkspace())).toBe(false);
    expect(await hasDevicePlansBesideEmptyCloud(emptyLocalWorkspace(), async () => { throw new Error("storage unavailable"); })).toBe(false);
  });
});
