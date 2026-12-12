import homeMetadata from "../src/betaHomeMeta.json";
import appRelease from "./beta-app-release.json";

const sitePage = /^\/beta(?:\/?|\/(?:privacy|features\/(?:workspace|plugins|ai|execute|planning)|principles(?:\/(?:jev|feedback|time|control|views|records))?)\/?)$/;

const demoPage = /^\/beta\/product-demo\/(?:workspace|ai|execute|planning)\/?$/;

const githubRepository = "shawn89890916/NavoPath-planner";
const releaseFeed = `https://api.github.com/repos/${githubRepository}/releases?per_page=20`;
const windowsInstaller = "NavoPath-Setup.exe";
const fallbackTag = "v2.0.0-beta.46";
const betaTagPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-beta\.([1-9]\d*)$/;
const installerUrl = tag => `https://github.com/${githubRepository}/releases/download/${tag}/${windowsInstaller}`;

function betaVersion(tag) {
  if (typeof tag !== "string") return null;
  const match = betaTagPattern.exec(tag);
  return match ? match.slice(1).map(BigInt) : null;
}

function newerVersion(version, current) {
  for (let i = 0; i < version.length; i++) {
    if (version[i] !== current[i]) return version[i] > current[i];
  }
  return false;
}

async function redirectToBetaInstaller() {
  let latestTag = fallbackTag;
  let latestVersion = betaVersion(fallbackTag);
  try {
    const feed = await fetch(releaseFeed, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "NavoPath-Website-Beta" },
      signal: AbortSignal.timeout(1500),
      redirect: "error",
      cf: { cacheEverything: true, cacheTtlByStatus: { "200": 120, "400-599": 0 } },
    });
    const releases = feed.ok ? await feed.json() : null;
    if (Array.isArray(releases)) {
      for (const release of releases) {
        if (release?.draft !== false || release.prerelease !== true) continue;
        const version = betaVersion(release.tag_name);
        if (!version || !newerVersion(version, latestVersion)) continue;
        const expected = installerUrl(release.tag_name);
        if (!Array.isArray(release.assets) || !release.assets.some(asset =>
          asset?.name === windowsInstaller && asset.state === "uploaded" &&
          asset.browser_download_url === expected
        )) continue;
        latestTag = release.tag_name;
        latestVersion = version;
      }
    }
  } catch {
    // Keep downloads working during an upstream outage or rate limit.
  }
  return new Response(null, { status: 302, headers: {
    Location: installerUrl(latestTag),
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex",
  } });
}

function attribute(value) {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/beta" && !url.pathname.startsWith("/beta/")) {
      return new Response("Not found", { status: 404 });
    }

    if (url.pathname === "/beta/download" || url.pathname === "/beta/download/") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      return redirectToBetaInstaller();
    }

    const home = url.pathname === "/beta" || url.pathname === "/beta/";
    const preferredLanguage = request.headers.get("Accept-Language")?.split(",")[0]?.toLowerCase();
    const requestedLanguage = url.searchParams.get("lang");
    const language = requestedLanguage === "zh" || requestedLanguage === "en"
      ? requestedLanguage
      : preferredLanguage?.startsWith("zh") ? "zh" : "en";

    if (demoPage.test(url.pathname) || sitePage.test(url.pathname)) {
      url.pathname = demoPage.test(url.pathname) ? "/beta/runtime/index.html" : "/beta/index.html";
      url.search = "";
    }
    const asset = await env.ASSETS.fetch(new Request(url, request));
    const response = new Response(asset.body, asset);
    response.headers.set("X-Robots-Tag", "noindex");
    if (!home || !asset.ok || !asset.headers.get("Content-Type")?.includes("text/html")) return response;

    const metadata = homeMetadata[language];
    response.headers.append("Vary", "Accept-Language");
    return new HTMLRewriter()
      .on("html", { element: element => element.setAttribute("lang", language === "zh" ? "zh-CN" : "en") })
      .on("title", { element: element => element.setInnerContent(metadata.title) })
      .on('meta[name="description"]', { element: element => element.setAttribute("content", metadata.description) })
      .on("head", { element: element => {
        element.append(`<meta name="navopath-desktop-release" content="${attribute(appRelease.tag)}"><meta property="og:title" content="${attribute(metadata.title)}"><meta property="og:description" content="${attribute(metadata.share)}">`, { html: true });
      } })
      .transform(response);
  },
};
