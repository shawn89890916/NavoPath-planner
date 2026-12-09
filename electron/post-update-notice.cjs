const fs = require("node:fs");
const { valid, gt } = require("semver");

function readSmallFile(file) {
  try {
    if (fs.statSync(file).size <= 256) return fs.readFileSync(file, "utf8").trim();
  } catch {}
  return "";
}

function takePostUpdateNotice({ version, highlights, profileFile, installerFile }) {
  if (!valid(version)) return null;
  const last = valid(readSmallFile(profileFile));
  // Keep the highest already-launched version, even after a downgrade.
  if (last && !gt(version, last)) return null;
  const [previous, installed, extra] = readSmallFile(installerFile).split("|");
  const installerUpgrade = !extra && installed === version && valid(previous) && gt(version, previous);
  try {
    fs.writeFileSync(profileFile + ".tmp", version, "utf8");
    fs.renameSync(profileFile + ".tmp", profileFile);
  } catch {
    return null; // Don't show a notice we cannot persist as shown.
  }
  return (last || installerUpgrade) && highlights ? { version, highlights } : null;
}

module.exports = { takePostUpdateNotice };
