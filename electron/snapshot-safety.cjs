const fs = require("node:fs");
const path = require("node:path");

const { workspaceBackupBytes: MAX_SNAPSHOT_BYTES } = require("./backup-limits.json");
const MAX_AUTOMATIC_LOCAL_BACKUPS = 50;
const LEGACY_LATEST = "navopath-snapshot-latest.json";
const MANUAL_PREFIX = "navopath-snapshot-manual-";
const DEVICE_PREFIX = "navopath-snapshot-device-";
const SNAPSHOT_FILE_PATTERN = /^navopath-snapshot-(?:latest|(?:(?:manual|device)-)?\d{4}-\d{2}-\d{2}T[\d-]+Z)\.json$/;
const STAMPED_SNAPSHOT_PATTERN = /^navopath-snapshot-\d{4}-\d{2}-\d{2}T[\d-]+Z\.json$/;

function isSafeSnapshotFileName(fileName) {
  return typeof fileName === "string" && path.basename(fileName) === fileName && SNAPSHOT_FILE_PATTERN.test(fileName);
}

function isStampedSnapshotFileName(fileName) {
  return typeof fileName === "string" && path.basename(fileName) === fileName && STAMPED_SNAPSHOT_PATTERN.test(fileName);
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertSnapshotPayload(payload) {
  if (!isRecord(payload)) throw new TypeError("Snapshot payload must be an object.");
  for (const key of ["data", "settings", "authUser", "pluginData"]) {
    if (payload[key] != null && !isRecord(payload[key])) {
      throw new TypeError(`Snapshot ${key} must be an object or null.`);
    }
  }
}

function isSnapshotFileSizeAllowed(size) {
  return Number.isSafeInteger(size) && size >= 0 && size <= MAX_SNAPSHOT_BYTES;
}

function serializeSnapshot(payload, appVersion, exportedAt = new Date().toISOString(), maxBytes = MAX_SNAPSHOT_BYTES) {
  assertSnapshotPayload(payload);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new TypeError("Snapshot byte limit must be a non-negative safe integer.");
  }
  const snapshot = {
    exportedAt,
    appVersion,
    data: payload.data ?? null,
    settings: payload.settings ?? null,
    authUser: payload.authUser ?? null,
    pluginData: payload.pluginData,
  };
  const formatted = JSON.stringify(snapshot, null, 2);
  if (Buffer.byteLength(formatted, "utf8") <= maxBytes) return formatted;
  const source = JSON.stringify(snapshot);
  if (Buffer.byteLength(source, "utf8") > maxBytes) {
    throw new RangeError("Snapshot exceeds the maximum local file size.");
  }
  return source;
}

function writeSnapshotFile(filePath, source) {
  const temporaryPath = `${filePath}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, source, "utf8");
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    try {
      fs.unlinkSync(temporaryPath);
    } catch {
      // Preserve the original write error.
    }
    throw error;
  }
}

function readSnapshotFile(filePath) {
  if (!isSnapshotFileSizeAllowed(fs.statSync(filePath).size)) {
    throw new RangeError("Snapshot exceeds the maximum local file size.");
  }
  const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));
  assertSnapshotPayload(payload);
  return payload;
}

function snapshotPath(dir, iso, manual = false, device = false) {
  const prefix = manual ? MANUAL_PREFIX : device ? DEVICE_PREFIX : "navopath-snapshot-";
  return path.join(dir, prefix + iso.replace(/[:.]/g, "-") + ".json");
}

function writeManagedSnapshots(dir, payload, appVersion, now = Date.now()) {
  assertSnapshotPayload(payload);
  const manual = payload.forceStamped === true;
  const batch = payload.snapshots ?? [payload];
  if (!Array.isArray(batch) || !batch.length || batch.length > MAX_AUTOMATIC_LOCAL_BACKUPS || (manual && payload.snapshots)) {
    throw new TypeError("Invalid local snapshot batch.");
  }
  for (const item of batch) assertSnapshotPayload(item);
  fs.mkdirSync(dir, { recursive: true });
  let newestPath;
  const wroteAccount = batch.some(item => item.workspaceScope !== "device");
  const wroteDevice = batch.some(item => item.workspaceScope === "device");
  for (const item of batch) {
    const timestamp = Date.parse(item.exportedAt || "");
    const exportedAt = new Date(Number.isFinite(timestamp) ? timestamp : now).toISOString();
    newestPath = snapshotPath(dir, exportedAt, manual, item.workspaceScope === "device");
    writeSnapshotFile(newestPath, serializeSnapshot(item, appVersion, exportedAt));
  }
  if (!manual && wroteAccount) {
    const legacyPath = path.join(dir, LEGACY_LATEST);
    if (fs.existsSync(legacyPath)) {
      try {
        const legacy = readSnapshotFile(legacyPath);
        const parsed = Date.parse(legacy.exportedAt || "");
        const iso = new Date(Number.isFinite(parsed) ? parsed : fs.statSync(legacyPath).mtimeMs).toISOString();
        const migratedPath = snapshotPath(dir, iso);
        if (!fs.existsSync(migratedPath)) writeSnapshotFile(migratedPath, serializeSnapshot(legacy, legacy.appVersion || appVersion, iso));
        fs.unlinkSync(legacyPath);
      } catch {
        // Keep a legacy file if conversion failed; never erase its only copy.
      }
    }
    const automatic = fs.readdirSync(dir).filter(isStampedSnapshotFileName).sort().reverse();
    for (const stale of automatic.slice(MAX_AUTOMATIC_LOCAL_BACKUPS)) {
      fs.unlinkSync(path.join(dir, stale));
    }
  }
  if (!manual && wroteDevice) {
    const device = fs.readdirSync(dir).filter(name => name.startsWith(DEVICE_PREFIX) && isSafeSnapshotFileName(name)).sort().reverse();
    for (const stale of device.slice(MAX_AUTOMATIC_LOCAL_BACKUPS)) fs.unlinkSync(path.join(dir, stale));
  }
  return { ok: true, path: newestPath, ...(manual ? { stampedPath: newestPath } : {}) };
}

function listSnapshotEntries(dir, maxEntries = MAX_AUTOMATIC_LOCAL_BACKUPS) {
  if (!fs.existsSync(dir)) return [];
  const names = fs.readdirSync(dir).filter(isSafeSnapshotFileName).sort().reverse();
  const entries = [];
  let automatic = 0;
  let deviceCount = 0;
  for (const fileName of names) {
    const manual = fileName.startsWith(MANUAL_PREFIX);
    const device = fileName.startsWith(DEVICE_PREFIX);
    if (!manual && (device ? deviceCount : automatic) >= maxEntries) continue;
    const filePath = path.join(dir, fileName);
    try {
      const stat = fs.statSync(filePath);
      const payload = readSnapshotFile(filePath);
      const tasks = Array.isArray(payload.data?.tasks) ? payload.data.tasks.length : 0;
      const projects = Array.isArray(payload.data?.projects) ? payload.data.projects.length : 0;
      entries.push({
        fileName,
        exportedAt: typeof payload.exportedAt === "string" ? payload.exportedAt : stat.mtime.toISOString(),
        appVersion: typeof payload.appVersion === "string" ? payload.appVersion : "",
        sizeBytes: stat.size,
        taskCount: tasks,
        projectCount: projects,
        isLatest: !manual && (device ? deviceCount : automatic) === 0,
      });
      if (!manual) { if (device) deviceCount += 1; else automatic += 1; }
    } catch {
      // Skip unreadable or oversized snapshot entries rather than hiding healthy backups.
    }
  }
  return entries.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt));
}

function readLatestManagedSnapshot(dir, accountId) {
  if (!fs.existsSync(dir)) return null;
  const names = fs.readdirSync(dir).filter((name) => name === LEGACY_LATEST || isStampedSnapshotFileName(name)).sort().reverse();
  for (const name of names) {
    try {
      const snapshot = readSnapshotFile(path.join(dir, name));
      if (accountId && (snapshot.authUser?.id !== accountId || !snapshot.settings
        || !Array.isArray(snapshot.data?.tasks) || !Array.isArray(snapshot.data?.projects))) continue;
      return snapshot;
    } catch { /* Try the next healthy snapshot. */ }
  }
  return null;
}

module.exports = {
  MAX_SNAPSHOT_BYTES,
  MAX_AUTOMATIC_LOCAL_BACKUPS,
  isSafeSnapshotFileName,
  isSnapshotFileSizeAllowed,
  isStampedSnapshotFileName,
  listSnapshotEntries,
  readLatestManagedSnapshot,
  readSnapshotFile,
  serializeSnapshot,
  writeManagedSnapshots,
  writeSnapshotFile,
};
