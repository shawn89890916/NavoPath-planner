const fs = require("node:fs");
const path = require("node:path");

const MAX_SNAPSHOT_BYTES = 21 * 1024 * 1024;
const STAMPED_SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000;
const SNAPSHOT_FILE_PATTERN = /^navopath-snapshot-(?:latest|\d{4}-\d{2}-\d{2}T[\d-]+Z)\.json$/;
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
  for (const key of ["data", "settings", "authUser"]) {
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
  const source = JSON.stringify({
    exportedAt,
    appVersion,
    data: payload.data ?? null,
    settings: payload.settings ?? null,
    authUser: payload.authUser ?? null,
  }, null, 2);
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

function listSnapshotEntries(dir, maxEntries = 10) {
  if (!fs.existsSync(dir)) return [];
  const names = fs.readdirSync(dir)
    .filter((name) => isSafeSnapshotFileName(name))
    .sort()
    .reverse();
  const entries = [];
  for (const fileName of names) {
    if (fileName === "navopath-snapshot-latest.json" && names.some((other) => other !== fileName)) {
      continue;
    }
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
        isLatest: fileName === "navopath-snapshot-latest.json",
      });
    } catch {
      // Skip unreadable or oversized snapshot entries rather than hiding healthy backups.
    }
    if (entries.length >= maxEntries) break;
  }
  return entries.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt));
}

module.exports = {
  MAX_SNAPSHOT_BYTES,
  STAMPED_SNAPSHOT_INTERVAL_MS,
  isSafeSnapshotFileName,
  isSnapshotFileSizeAllowed,
  isStampedSnapshotFileName,
  listSnapshotEntries,
  readSnapshotFile,
  serializeSnapshot,
  writeSnapshotFile,
};
