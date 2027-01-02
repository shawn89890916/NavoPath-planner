// Verified public GitHub Desktop releases (2027-01-03), excluding source-only tags and plugin assets.
// Official listing: https://api.github.com/repos/shawn89890916/NavoPath-planner/releases
// Numeric ranges encode only versions with a public EXE or DMG, not just Git refs.
export const officialReleaseRoot = "https://github.com/shawn89890916/NavoPath-planner/releases";
const stablePatches: Record<string, string> = {
  "1.0": "0",
  "1.1": "0-2",
  "1.2": "0,2-3,5-47,49",
  "1.3": "0-3,5-8",
  "1.4": "2-8,10-14",
  "1.5": "0-1",
  "1.6": "0-3",
  "2.0": "0",
  "2.1": "0",
  "2.2": "0-2",
};
const betaNumbers: Record<string, string> = {
  "1.5.2": "1-2",
  "1.6.1": "2",
  "1.6.3": "1-15",
  "1.6.4": "1-2",
  "1.7.0": "1-8,10-45,47-54,56-67,69-71,73,75,77-80,82-108,110-112,116,118,122-123,125-127,130,132-133,136-137,139,142-153",
  "2.0.0": "1,3-13,15-21,23-25,27-47",
  "2.0.1": "1-2,4-5",
  "2.2.0": "1-12,14-25",
  "2.2.1": "2-7",
  "2.2.2": "1-2,5-17",
  "2.2.3": "2-3,6-25,29-32,34-35,37-44,46-54,56-62,64-67",
};

function versions(families: Record<string, string>, separator: string) {
  return Object.entries(families).flatMap(([series, ranges]) => ranges.split(",").flatMap(range => {
    const [start, end = start] = range.split("-").map(Number);
    return Array.from({ length: end - start + 1 }, (_, offset) => series + separator + (start + offset));
  }));
}
export const verifiedDesktopReleaseVersions = new Set([
  ...versions(stablePatches, "."), ...versions(betaNumbers, "-beta."),
]);

export function desktopVersion(component: string) {
  const note = /^Desktop · (\d+\.\d+\.\d+)(?: Beta (\d+))?$/.exec(component);
  return note ? note[1] + (note[2] ? "-beta." + note[2] : "") : undefined;
}

export function verifiedDesktopReleaseUrl(version?: string) {
  return version && verifiedDesktopReleaseVersions.has(version) ? officialReleaseRoot + "/tag/v" + version : undefined;
}

// Published entries without an exact bilingual note in the release/tag sources.
// Dates are the GitHub publication day in the same Shanghai time zone as CHANGELOG.md.
export const archivedDesktopReleases = [
  ["1.7.0-beta.36", "2026-11-20", "missing"],
  ["1.7.0-beta.2", "2026-11-05", "missing"],
  ["1.7.0-beta.1", "2026-11-05", "missing"],
  ["1.6.4-beta.2", "2026-11-05", "tag"],
  ["1.6.1-beta.2", "2026-11-04", "missing"],
  ["1.3.8", "2026-07-19", "missing"],
  ["1.3.7", "2026-07-19", "missing"],
  ["1.3.6", "2026-07-19", "missing"],
  ["1.3.5", "2026-07-19", "missing"],
  ["1.3.1", "2026-07-15", "missing"],
  ["1.2.49", "2026-07-13", "missing"],
  ["1.2.47", "2026-07-13", "release"],
  ["1.2.46", "2026-07-13", "release"],
  ["1.2.45", "2026-07-13", "release"],
  ["1.2.44", "2026-07-13", "release"],
  ["1.2.43", "2026-07-13", "release"],
  ["1.2.41", "2026-07-12", "missing"],
  ["1.2.39", "2026-07-12", "missing"],
  ["1.2.37", "2026-07-11", "missing"],
  ["1.2.35", "2026-07-10", "missing"],
  ["1.2.34", "2026-07-08", "missing"],
  ["1.2.31", "2026-06-29", "release"],
  ["1.2.30", "2026-06-28", "missing"],
  ["1.2.29", "2026-06-26", "missing"],
  ["1.2.25", "2026-06-25", "release"],
  ["1.2.24", "2026-06-25", "release"],
  ["1.2.23", "2026-06-25", "missing"],
  ["1.2.21", "2026-06-25", "release"],
  ["1.2.20", "2026-06-25", "missing"],
  ["1.2.19", "2026-06-25", "missing"],
  ["1.2.18", "2026-06-25", "missing"],
  ["1.2.16", "2026-06-25", "missing"],
  ["1.2.15", "2026-06-25", "missing"],
  ["1.2.14", "2026-06-25", "release"],
  ["1.2.12", "2026-06-24", "release"],
  ["1.2.11", "2026-06-24", "missing"],
  ["1.2.10", "2026-06-24", "missing"],
  ["1.2.9", "2026-06-24", "release"],
  ["1.2.6", "2026-06-23", "release"],
  ["1.1.2", "2026-06-21", "release"],
  ["1.1.1", "2026-06-21", "release"],
] as const;
