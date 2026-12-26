const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  MAX_SNAPSHOT_BYTES,
  isSafeSnapshotFileName,
  isSnapshotFileSizeAllowed,
  listSnapshotEntries,
  readSnapshotFile,
  serializeSnapshot,
  writeSnapshotFile,
  writeManagedSnapshots,
  readLatestManagedSnapshot,
} = require("./snapshot-safety.cjs");

test("accepts snapshot files only within the local byte budget", () => {
  assert.equal(isSnapshotFileSizeAllowed(0), true);
  assert.equal(isSnapshotFileSizeAllowed(MAX_SNAPSHOT_BYTES), true);
  assert.equal(isSnapshotFileSizeAllowed(MAX_SNAPSHOT_BYTES + 1), false);
  assert.equal(isSnapshotFileSizeAllowed(-1), false);
  assert.equal(isSnapshotFileSizeAllowed(1.5), false);
});

test("serializes only bounded object-shaped snapshot payloads", () => {
  assert.throws(() => serializeSnapshot(null, "1.0.0"), /must be an object/);
  assert.throws(
    () => serializeSnapshot({ data: [] }, "1.0.0"),
    /data must be an object or null/,
  );
  assert.throws(
    () => serializeSnapshot({ data: { tasks: [] }, settings: { note: "long" } }, "1.0.0", undefined, 32),
    /maximum local file size/,
  );
  assert.deepEqual(
    JSON.parse(serializeSnapshot({ data: { tasks: [] } }, "1.2.3", "2026-07-27T00:00:00.000Z")),
    {
      exportedAt: "2026-07-27T00:00:00.000Z",
      appVersion: "1.2.3",
      data: { tasks: [] },
      settings: null,
      authUser: null,
    },
  );
});

test("compacts snapshots without dropping non-ASCII text or embedded packages", () => {
  const payload = { data: { tasks: [{ title: "阅读" }] }, pluginData: { version: 1, packages: { plugin: "QUJD" } } };
  const time = "2026-07-27T00:00:00.000Z";
  const full = JSON.parse(serializeSnapshot(payload, "1.2.3", time));
  const compactBytes = Buffer.byteLength(JSON.stringify(full), "utf8");
  const compact = serializeSnapshot(payload, "1.2.3", time, compactBytes);
  assert.equal(Buffer.byteLength(compact, "utf8"), compactBytes);
  assert.deepEqual(JSON.parse(compact), full);
  assert.throws(() => serializeSnapshot(payload, "1.2.3", time, compactBytes - 1), /maximum local file size/);
});

test("atomically replaces snapshots and rejects oversized reads before parsing", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-snapshot-"));
  const filePath = path.join(directory, "snapshot.json");
  try {
    fs.writeFileSync(filePath, '{"marker":"old"}', "utf8");
    const source = serializeSnapshot({ data: { tasks: [] } }, "1.2.3");
    writeSnapshotFile(filePath, source);
    assert.deepEqual(readSnapshotFile(filePath).data, { tasks: [] });
    assert.equal(fs.existsSync(`${filePath}.tmp`), false);

    fs.truncateSync(filePath, MAX_SNAPSHOT_BYTES + 1);
    assert.throws(() => readSnapshotFile(filePath), /maximum local file size/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("validates snapshot filenames and lists healthy snapshots newest first", () => {
  assert.equal(isSafeSnapshotFileName("navopath-snapshot-latest.json"), true);
  assert.equal(isSafeSnapshotFileName("navopath-snapshot-2026-12-02T08-00-00-000Z.json"), true);
  assert.equal(isSafeSnapshotFileName("../navopath-snapshot-latest.json"), false);
  assert.equal(isSafeSnapshotFileName("auth-session.json"), false);

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-snapshot-list-"));
  try {
    writeSnapshotFile(
      path.join(directory, "navopath-snapshot-2026-12-01T08-00-00-000Z.json"),
      serializeSnapshot({ data: { tasks: [{ id: "1" }], projects: [] } }, "2.0.0-beta.17", "2026-12-01T08:00:00.000Z"),
    );
    writeSnapshotFile(
      path.join(directory, "navopath-snapshot-2026-12-02T08-00-00-000Z.json"),
      serializeSnapshot({ data: { tasks: [{ id: "1" }, { id: "2" }], projects: [{ id: "p1" }] } }, "2.0.0-beta.17", "2026-12-02T08:00:00.000Z"),
    );
    fs.writeFileSync(path.join(directory, "navopath-snapshot-2026-12-02T09-00-00-000Z.json"), "{broken", "utf8");
    const entries = listSnapshotEntries(directory, 10);
    assert.deepEqual(entries.map((entry) => [entry.fileName, entry.taskCount, entry.projectCount]), [
      ["navopath-snapshot-2026-12-02T08-00-00-000Z.json", 2, 1],
      ["navopath-snapshot-2026-12-01T08-00-00-000Z.json", 1, 0],
    ]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("allows only the primary renderer to read or write desktop recovery snapshots", () => {
  const electronMainSource = fs.readFileSync(path.resolve("electron", "main.cjs"), "utf8");
  const rendererSource = fs.readFileSync(path.resolve("src", "main.tsx"), "utf8");

  assert.match(electronMainSource, /handleTrusted\("backup:writeSnapshot", \(event, payload\) => \{/);
  assert.match(electronMainSource, /handleTrusted\("backup:readLatest", \(event, accountId\) => \{/);
  assert.match(electronMainSource, /handleTrusted\("backup:listSnapshots", \(event\) => \{/);
  assert.match(electronMainSource, /handleTrusted\("backup:readSnapshot", \(event, fileName\) => \{/);
  assert.match(electronMainSource, /handleTrusted\("backup:openDirectory", async \(event\) => \{/);
  assert.equal(
    electronMainSource.match(/if \(!isPrimaryWindowEvent\(event\)\) return \{ ok: false,/g)?.length,
    5,
  );
  assert.match(rendererSource, /const isCompactWindowRoute = routeSearchParams\.get\("compactWindow"\) === "1";/);
  assert.match(rendererSource, /if \(isCompactWindowRoute \|\| productDemo \|\| !nextData \|\| !nextSettings/);
  assert.match(rendererSource, /createWorkspaceBackupQueue/);
  const browserBackupSource = fs.readFileSync(path.resolve("src", "localAutoBackup.ts"), "utf8");
  assert.match(browserBackupSource, /window\.desktopApi\.writeSnapshot\(\{ snapshots \}\)/);
});

test("keeps fifty automatic edit checkpoints, migrates the old latest, and never prunes a manual archive", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-snapshot-retention-"));
  const start = Date.parse("2026-12-09T08:00:00Z");
  const item = (i) => ({ exportedAt: new Date(start + i * 1000).toISOString(), data: { tasks: [{ id: String(i) }] }, settings: {} });
  try {
    const legacy = item(-1);
    writeSnapshotFile(path.join(directory, "navopath-snapshot-latest.json"), serializeSnapshot(legacy, "legacy", legacy.exportedAt));
    assert.equal(readLatestManagedSnapshot(directory).data.tasks[0].id, "-1");
    const manual = writeManagedSnapshots(directory, { ...item(999), forceStamped: true }, "new");
    assert.match(manual.path, /snapshot-manual-/);
    assert.equal(readLatestManagedSnapshot(directory).data.tasks[0].id, "-1");
    writeManagedSnapshots(directory, { snapshots: [item(0), item(1)] }, "new");
    assert.equal(listSnapshotEntries(directory).length, 4);
    assert.ok(!fs.existsSync(path.join(directory, "navopath-snapshot-latest.json")));
    writeManagedSnapshots(directory, { snapshots: Array.from({ length: 50 }, (_, i) => item(2 + i)) }, "new");
    const entries = listSnapshotEntries(directory);
    assert.equal(entries.length, 51);
    assert.equal(fs.readdirSync(directory).length, 51);
    assert.equal(entries.filter((entry) => entry.isLatest).length, 1);
    assert.equal(readLatestManagedSnapshot(directory).data.tasks[0].id, "51");
    assert.equal(readSnapshotFile(manual.path).data.tasks[0].id, "999");
    assert.equal(readSnapshotFile(path.join(directory, entries.at(-1).fileName)).data.tasks[0].id, "2");
    assert.throws(() => writeManagedSnapshots(directory, { snapshots: Array(51).fill(item(0)) }, "new"), /Invalid local snapshot batch/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("device-only backup rotation never deletes or replaces account backups", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-device-snapshot-"));
  const at = Date.parse("2026-12-12T08:00:00Z");
  const account = { exportedAt: new Date(at).toISOString(), data: { tasks: [{ id: "account-task" }] }, authUser: { id: "account" } };
  try {
    writeManagedSnapshots(directory, account, "new");
    const device = (index) => ({
      workspaceScope: "device", exportedAt: new Date(at + index * 1000).toISOString(),
      data: { tasks: [{ id: String(index) }] },
    });
    writeManagedSnapshots(directory, { snapshots: Array.from({ length: 50 }, (_, index) => device(index)) }, "new");
    writeManagedSnapshots(directory, device(50), "new");
    const entries = listSnapshotEntries(directory);
    assert.equal(entries.length, 51);
    assert.equal(entries.filter(({ fileName }) => fileName.includes("-device-")).length, 50);
    assert.equal(readLatestManagedSnapshot(directory).data.tasks[0].id, "account-task");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("offline upgrade selects the newest healthy automatic backup for the current account only", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "navopath-account-snapshot-"));
  const start = Date.parse("2026-12-11T12:00:00.000Z");
  const snapshot = (i, id, workspaceScope) => ({
    exportedAt: new Date(start + i * 1000).toISOString(), authUser: id ? { id } : null, workspaceScope,
    data: { tasks: [{ id: String(i) }], projects: [] }, settings: {},
  });
  try {
    writeManagedSnapshots(directory, { snapshots: [
      snapshot(0, "account-a"), snapshot(1, "account-a"), snapshot(2, "account-b"), snapshot(3, null),
      snapshot(4, "account-a", "device"),
    ] }, "2.0.0-beta.46");
    assert.equal(readLatestManagedSnapshot(directory, "account-a").data.tasks[0].id, "1");
    assert.equal(readLatestManagedSnapshot(directory, "account-b").data.tasks[0].id, "2");
    assert.equal(readLatestManagedSnapshot(directory, "unknown"), null);
    assert.equal(readLatestManagedSnapshot(directory).data.tasks[0].id, "3");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("keeps portable plugin data in the disk snapshot without copying arbitrary fields", () => {
  const payload = { data: { tasks: [], projects: [] }, settings: {},
    pluginData: { version: 1, readingV1: { version: 1, books: [], taskLinks: [] } },
    connectionSecrets: "never export" };
  const result = JSON.parse(serializeSnapshot(payload, "test"));
  assert.deepEqual(result.pluginData, payload.pluginData);
  assert.equal(result.connectionSecrets, undefined);
});
