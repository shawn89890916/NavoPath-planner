import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ engines: vi.fn(), check: vi.fn(), batch: vi.fn(), config: vi.fn() }));
vi.mock("./serviceCore", () => ({
  ExtensionService: class {
    constructor() { mocks.engines(); }
    readonly marker = "instance";
    subscribe() {}
    getSnapshot() { return {}; }
    async checkUpdates() { mocks.check(this.marker); }
    async updateAll(kind = "plugin", retry = false) { mocks.batch(this.marker, kind, retry); }
    async saveConfig(key: string, patch: unknown) { mocks.config(this.marker, key, patch); }
  },
}));
import { extensionService } from "./service";

it("keeps the plugin engine lazy and forwards deferred update calls with their real receiver and defaults", async () => {
  expect(mocks.engines).not.toHaveBeenCalled();
  await Promise.all([extensionService.checkUpdates(), extensionService.updateAll(), extensionService.saveConfig("official:weather", { city: "瑞安" })]);
  expect(mocks.engines).toHaveBeenCalledOnce();
  expect(mocks.check).toHaveBeenCalledWith("instance");
  expect(mocks.batch).toHaveBeenCalledWith("instance", "plugin", false);
  expect(mocks.config).toHaveBeenCalledWith("instance", "official:weather", { city: "瑞安" });
});
