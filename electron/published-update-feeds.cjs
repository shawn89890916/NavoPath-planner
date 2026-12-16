const { rcompare, valid } = require("semver");
const repo = "shawn89890916/NavoPath-planner";
const api = `https://api.github.com/repos/${repo}/releases`;
const download = `https://github.com/${repo}/releases/download/`;

function publishedFeeds(releases, acceptsBeta, platform) {
  const candidates = new Map();
  for (const release of releases) {
    const tag = release?.tag_name;
    if (release?.draft !== false || !release.published_at || typeof tag !== "string" ||
        !/^v\d+\.\d+\.\d+(?:-beta\.[1-9]\d*)?$/.test(tag) || !valid(tag)) continue;
    const beta = /-beta\./.test(tag);
    if (release.prerelease !== beta || (beta && !acceptsBeta)) continue;
    const url = `${download}${tag}/`;
    const channel = beta ? "beta" : "latest";
    const mac = platform === "darwin";
    const expected = [
      `${channel}${mac ? "-mac" : ""}.yml`,
      ...(mac ? ["NavoPath-macOS-universal.dmg", "NavoPath-macOS-arm64.dmg", "NavoPath-macOS-x64.dmg"] : ["NavoPath-Setup.exe"]),
    ];
    if (!Array.isArray(release.assets) || !expected.every(name => release.assets.some(asset => asset?.name === name &&
      asset.state === "uploaded" && asset.size > 0 && asset.browser_download_url === url + name))) continue;
    candidates.set(tag, { version: tag.slice(1), channel, url });
  }
  return [...candidates.values()].sort((a, b) => rcompare(a.version, b.version));
}

// GitHub's official latest-download URL only resolves to a public stable
// release. It does not consume the REST API quota.
async function stableFallback(platform, request) {
  const name = platform === "darwin" ? "latest-mac.yml" : "latest.yml";
  const response = await request(`https://github.com/${repo}/releases/latest/download/${name}`, {
    method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(5000),
  });
  if (![301, 302, 307, 308].includes(response.status)) return null;
  const target = response.headers.get("location");
  if (!target?.startsWith(download) || !target.endsWith("/" + name)) return null;
  const tag = target.slice(download.length, -(name.length + 1));
  if (!/^v\d+\.\d+\.\d+$/.test(tag) || !valid(tag)) return null;
  const url = download + tag + "/";
  const installers = platform === "darwin"
    ? ["NavoPath-macOS-universal.dmg", "NavoPath-macOS-arm64.dmg", "NavoPath-macOS-x64.dmg"]
    : ["NavoPath-Setup.exe"];
  const checks = await Promise.all(installers.map(installer => request(url + installer, {
    method: "HEAD", signal: AbortSignal.timeout(5000),
  })));
  return checks.every(result => result.ok) ? { version: tag.slice(1), channel: "latest", url } : null;
}

const publishedCache = new Map();

async function loadPublishedFeeds(acceptsBeta, platform = process.platform, request = fetch) {
  const cacheKey = `${platform}:${Boolean(acceptsBeta)}`;
  const cached = request === fetch ? publishedCache.get(cacheKey) : undefined;
  if (cached && Date.now() - cached.time < 60_000) return cached.feeds;
  const read = async suffix => {
    const response = await request(api + suffix, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "NavoPath-Desktop" },
      signal: AbortSignal.timeout(5000), redirect: "error",
    });
    if (!response.ok) throw new Error("Release listing unavailable");
    return response.json();
  };
  const [stable, recent] = await Promise.allSettled([read("/latest"), read("?per_page=30")]);
  const releases = recent.status === "fulfilled" && Array.isArray(recent.value) ? recent.value : [];
  const feeds = publishedFeeds(stable.status === "fulfilled" ? [stable.value, ...releases] : releases, acceptsBeta, platform);
  if (!feeds.some(feed => feed.channel === "latest")) {
    const fallback = await stableFallback(platform, request).catch(() => null);
    if (fallback) feeds.push(fallback);
    feeds.sort((a, b) => rcompare(a.version, b.version));
  }
  if (!feeds.length) throw new Error("No completed release with updater assets");
  // Do not cache a rate-limited/partial lookup or extend an expired result.
  if (request === fetch && stable.status === "fulfilled" && recent.status === "fulfilled") {
    publishedCache.set(cacheKey, { time: Date.now(), feeds });
  }
  return feeds;
}

module.exports = { publishedFeeds, loadPublishedFeeds };
