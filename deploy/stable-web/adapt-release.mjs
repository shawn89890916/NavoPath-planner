import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [, , source, tag] = process.argv;
const webBetaException = "v2.2.0-beta.15";
if (!source || (!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag ?? "") && tag !== webBetaException)) {
  throw new Error("Expected an exact approved release tag");
}

const pkg = JSON.parse(readFileSync(resolve(source, "package.json"), "utf8"));
if (`v${pkg.version}` !== tag) throw new Error("Published tag and source package version disagree");

// Hosting additions only. Abort when a future release rearranges the affected
// code instead of silently serving the marketing page or changing auth behavior.
function adapt(path, edits) {
  const file = resolve(source, path);
  let text = readFileSync(file, "utf8");
  for (const [before, after, alreadySupported = after] of edits) {
    if (text.includes(alreadySupported)) continue;
    if (text.split(before).length !== 2) throw new Error(`Stable web hosting anchor changed in ${path}`);
    text = text.replace(before, after);
  }
  writeFileSync(file, text);
}

adapt("src/main.tsx", [
  [
    "  const isWorkspaceRoute = Boolean(productDemo)",
    '  const isWorkspaceHome = window.location.hostname === "app.navopath.com" && window.location.pathname === "/";\n  const isWorkspaceRoute = isWorkspaceHome || Boolean(productDemo)',
  ],
]);
adapt("src/supabasePlannerApi.ts", [
  [
    '  return new URL("/app?auth_callback=1", window.location.origin).toString();',
    '  const origin = window.location.origin;\n  return new URL("/app?auth_callback=1", origin === "https://app.navopath.com" ? "https://navopath.com" : origin).toString();',
    'return new URL("/app?auth_callback=1", origin === "https://app.navopath.com" ? "https://navopath.com" : origin).toString();',
  ],
  [
    '(pageUrl.hostname === "navopath.com"\n',
    '(pageUrl.hostname === "navopath.com"\n      || pageUrl.hostname === "app.navopath.com"\n',
  ],
  [
    'const origin = window.desktopApi || !["https:", "http:"].includes(pageUrl.protocol)',
    'const origin = window.desktopApi || pageUrl.hostname === "app.navopath.com" || !["https:", "http:"].includes(pageUrl.protocol)',
  ],
]);
