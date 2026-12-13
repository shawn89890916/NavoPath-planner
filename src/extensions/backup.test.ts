import { expect, it } from "vitest";
import { getDefaultSettings } from "../defaultSettings";
import { mergeExtensionSettings, normalizeExtensionPreferences } from "./packages";
import { cachePut } from "./cache";
import { capturePortablePluginData, describeBackupPlugins, parsePortablePluginData, restoredExtensionSettings } from "./backup";
import type { InstalledExtension } from "./model";

const time = "2026-12-12T00:00:00.000Z";
const restoredAt = "2026-12-14T00:00:00.000Z";
const item = (id: string, sha256 = "1".repeat(64), enabled = true): InstalledExtension => ({
  key: `official:${id}`, sourceId: "official", sha256, enabled, installedAt: time,
  downloadUrl: `https://navopath.com/extensions/${id}.json`,
  manifest: { id, name: id, version: "1.0.0", description: "Test", author: "NavoPath",
    kind: "plugin", apiVersion: 1, minAppVersion: "1.0.0", platforms: ["desktop", "web"], main: "main.js" },
});
const book = { id: "book", title: "A book", author: "A", status: "reading",
  progress: { unit: "percent", current: 30 }, createdAt: time, updatedAt: time };
const library = { version: 1, books: [book], taskLinks: [{ taskId: "task", bookId: "book" }] };

it("restores saved versions, flags and configuration, and does not import new grants", () => {
  const old = item("reading");
  const removed = item("other");
  const restored = { ...old, enabled: false };
  const current = { ...getDefaultSettings(),
    extensions: normalizeExtensionPreferences({ installed: { [old.key]: old, [removed.key]: removed } }),
    extensionConfigs: { [old.key]: { foo: 2 }, [removed.key]: { color: "red" } },
    extensionConfigUpdatedAt: { [old.key]: time, [removed.key]: time },
    extensionMcpAccess: { [removed.key]: "grant" },
  };
  const backup = { ...getDefaultSettings(),
    extensions: normalizeExtensionPreferences({ installed: { [old.key]: restored } }),
    extensionConfigs: { [old.key]: { foo: 1 } }, extensionMcpAccess: { [old.key]: "forged" },
  };
  const patch = restoredExtensionSettings(backup, current, true, restoredAt);
  expect(patch.extensions?.installed[old.key]).toMatchObject({ sha256: old.sha256, enabled: false });
  expect(patch.extensions?.installed[removed.key]).toBeUndefined();
  expect(patch.extensionMcpAccess).toEqual({ [removed.key]: false });
  expect(mergeExtensionSettings(current, patch).extensions?.installed[removed.key]).toBeUndefined();
  expect(mergeExtensionSettings(current, patch).extensionConfigs).toEqual({ [old.key]: { foo: 1 }, [removed.key]: {} });
  expect(restoredExtensionSettings(backup, current, false).extensions).toEqual(current.extensions);
  expect(describeBackupPlugins(backup, getDefaultSettings(), "en")).toContain("reading 1.0.0 (navopath.com)");
});

it("snapshots account-scoped portable data, preferring pending edits and excluding unknown fields", async () => {
  const installed = item("reading");
  const settings = { ...getDefaultSettings(),
    extensions: normalizeExtensionPreferences({ installed: { [installed.key]: installed } }) };
  const scoped = "account:backup-test:";
  await cachePut(scoped + "value:official:reading:library-v1", { ...library, books: [] });
  await cachePut(scoped + "pending:official:reading:library-v1", { remove: false, value: {
    ...library, secret: "exclude", books: [{ ...book, token: "exclude" }],
  } });
  const value = await capturePortablePluginData("backup-test", settings);
  expect(value).toEqual({ version: 1, readingV1: library });
  expect(await capturePortablePluginData("other-account", settings)).toEqual({ version: 1 });
  expect(parsePortablePluginData({ version: 1, readingV1: null })).toEqual({ version: 1, readingV1: null });
  expect(() => parsePortablePluginData({ version: 2 })).toThrow();
});

it("embeds local-only package bytes by hash, without importing arbitrary cache records", async () => {
  const imported = { ...item("other"), downloadUrl: undefined };
  const extensions = normalizeExtensionPreferences({ installed: { [imported.key]: imported } });
  await cachePut("account:backup-package:package:" + imported.sha256, new Uint8Array([1, 2, 3]));
  await cachePut("account:backup-package:pending:other:token", { value: "exclude" });
  expect(await capturePortablePluginData("backup-package", { extensions })).toEqual({
    version: 1, packages: { [imported.sha256]: "AQID" },
  });
  expect(() => parsePortablePluginData({ version: 1, packages: { bad: "AQID" } })).toThrow();
});
