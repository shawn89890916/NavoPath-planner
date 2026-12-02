
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function canonicalReleaseNotes(heading) {
  const changelog = await readFile(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const sections = changelog.replaceAll("\r\n", "\n").split(/^# NavoPath (更新日志|Changelog)[ \t]*$/m);
  const entries = { 更新日志: [], Changelog: [] };
  for (let i = 1; i < sections.length; i += 2) {
    const blocks = sections[i + 1].split(/^(?=#{1,3} )/m);
    entries[sections[i]].push(...blocks.filter(block => block.startsWith("### " + heading + "\n")));
  }
  const matches = Object.values(entries);
  if (matches.every(entries => entries.length === 0)) return null;
  if (matches.some(entries => entries.length !== 1)) throw Error("Release notes must match one entry in each language: " + heading);
  return matches.map(([block], index) => {
    const body = block.slice(block.indexOf("\n") + 1).trim();
    if (!/^#### /m.test(body) || !/^- /m.test(body)) throw Error("Missing release notes for " + heading);
    return "### " + ["中文", "English"][index] + "\n\n" + body;
  }).join("\n\n") + "\n";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [kind, output] = process.argv.slice(2);
  if (kind !== "desktop" || !output) throw Error("Usage: changelog-release-notes.mjs desktop <output-file>");
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const displayVersion = pkg.version.replace(/-beta\.(\d+)$/, " Beta $1");
  const notes = await canonicalReleaseNotes("Desktop · " + displayVersion);
  if (!notes) throw Error("Missing canonical desktop notes for " + displayVersion);
  await writeFile(output, notes);
}
