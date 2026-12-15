import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [, , source, tag] = process.argv;
const webBetaException = "v2.2.0-beta.24";
const appCloud = JSON.parse(readFileSync(new URL("./app-cloud.json", import.meta.url), "utf8"));
const appProject = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(appCloud.origin)?.[1];
if (JSON.stringify(appCloud.hosts) !== JSON.stringify(["app.navopath.com", "navopath.com"]) || !appProject || !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(appCloud.publishableKey)) {
  throw new Error("The app host requires its own project and public client key");
}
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
// Browser auth and sync on the app subdomain use a new project. The apex
// and pre-existing browser bundles keep their original keys and proxy path.
adapt("src/browserFallback.ts", [[
  "  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;\n  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;",
  `  const isNewAppCloud = ${JSON.stringify(appCloud.hosts)}.includes(window.location.hostname);\n  const supabaseUrl = isNewAppCloud ? ${JSON.stringify(appCloud.origin)} : import.meta.env.VITE_SUPABASE_URL;\n  const supabaseAnonKey = isNewAppCloud ? ${JSON.stringify(appCloud.publishableKey)} : import.meta.env.VITE_SUPABASE_ANON_KEY;`,
]]);
adapt("src/supabasePlannerApi.ts", [
  [
    '  const useSameOriginProxy = pageUrl.protocol === "https:"\n    && (pageUrl.hostname === "navopath.com"',
    `  const isNewAppCloud = ${JSON.stringify(appCloud.hosts)}.includes(pageUrl.hostname);\n  const useSameOriginProxy = pageUrl.protocol === "https:"\n    && (isNewAppCloud || pageUrl.hostname === "navopath.com"`,
  ],
  [
    '      requestUrl.pathname = `/api/supabase${requestUrl.pathname}`;',
    '      requestUrl.pathname = `/api/supabase${isNewAppCloud ? "/web-app" : ""}${requestUrl.pathname}`;',
  ],
]);
