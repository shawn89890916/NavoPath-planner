const test = require("node:test");
const assert = require("node:assert/strict");
const { publishedFeeds, loadPublishedFeeds } = require("./published-update-feeds.cjs");
const release = (tag, options = {}) => ({
  tag_name: tag, draft: false, prerelease: tag.includes("-beta."), published_at: "2026-12-16T00:00:00Z",
  assets: ["beta.yml", "beta-mac.yml", "latest.yml", "latest-mac.yml", "NavoPath-Setup.exe", "NavoPath-macOS-universal.dmg", "NavoPath-macOS-arm64.dmg", "NavoPath-macOS-x64.dmg"].map(name => ({
    name, state: "uploaded", size: 2,
    browser_download_url: "https://github.com/shawn89890916/NavoPath-planner/releases/download/" + tag + "/" + name,
  })), ...options,
});
test("Beta and stable select only matching published releases with uploaded GitHub platform assets", () => {
  const ghost = release("v2.2.2-beta.300", { published_at: null });
  const draft = release("v2.2.2-beta.400", { draft: true });
  const incomplete = release("v2.2.2-beta.500", { assets: [] });
  const bad = release("v2.2.2-beta.600");
  bad.assets[0].browser_download_url = "https://example.test/beta.yml";
  const stable = release("v2.2.1");
  const releases = [release("v2.2.2-beta.2"), ghost, stable, draft, incomplete, bad, release("v2.2.2-beta.10")];
  assert.deepEqual(publishedFeeds(releases, false, "win32").map(x => x.version), ["2.2.1"]);
  assert.deepEqual(publishedFeeds(releases, true, "win32").map(x => x.version), ["2.2.2-beta.10", "2.2.2-beta.2", "2.2.1"]);
  const winOnly = release("v2.2.2-beta.11");
  winOnly.assets = winOnly.assets.filter(x => !x.name.includes("mac"));
  assert.deepEqual(publishedFeeds([winOnly, stable], true, "darwin").map(x => x.version), ["2.2.1"]);
});
test("a failing Beta listing gracefully falls back to a completed stable release", async () => {
  const feeds = await loadPublishedFeeds(true, "win32", async url => (
    url.endsWith("/latest") ? Response.json(release("v2.2.1")) : new Response(null, { status: 403 })
  ));
  assert.deepEqual(feeds.map(x => x.version), ["2.2.1"]);
});


test("when REST is limited, official stable redirect and installer still qualify", async () => {
  const f = await loadPublishedFeeds(true, "win32", async (url, options) => {
    if (url.startsWith("https://api.github.com/")) return new Response(null, { status: 403 });
    assert.equal(options.method, "HEAD");
    if (url.includes("/latest/")) return new Response(null, {status: 302, headers: {
      Location: "https://github.com/shawn89890916/NavoPath-planner/releases/download/v2.2.1/latest.yml"
    }});
    assert.match(url, /\/v2\.2\.1\/NavoPath-Setup\.exe$/);
    return new Response(null, {status: 200});
  });
  assert.deepEqual(f.map(x => x.version), ["2.2.1"]);
});

test("temporary GitHub failures with no validated stable fallback fail closed", async () => {
  await assert.rejects(loadPublishedFeeds(true, "win32", async () => new Response(null, {status: 503})), /No completed release/);
  await assert.rejects(loadPublishedFeeds(false, "win32", async () => { throw Error("offline internal detail"); }), /No completed release/);
});

test("a latest redirect pointing at a prerelease is never trusted", async () => {
  await assert.rejects(loadPublishedFeeds(false, "win32", async (url) => (
    url.startsWith("https://api.github.com/") ? new Response(null, {status: 403}) :
      new Response(null, {status: 302, headers: {
        Location: "https://github.com/shawn89890916/NavoPath-planner/releases/download/v2.2.2-beta.7/latest.yml"
      }})
  )), /No completed release/);
});
