const test = require("node:test");
const assert = require("node:assert/strict");
const { AppUpdater } = require("electron-updater/out/AppUpdater");
const { GitHubProvider } = require("electron-updater/out/providers/GitHubProvider");
const { createDesktopUpdater } = require("./desktop-updater.cjs");

function githubHarness(currentVersion, stableVersion = "1.5.1", feedTags, stableHasBetaManifest = false, platform = "win32") {
  // Use the installed updater and GitHub provider with a local HTTP fixture.
  // This covers their real prerelease defaults, Atom selection and YAML paths.
  const updater = new AppUpdater(null, { version: currentVersion });
  updater.logger = null;
  updater.isUpdateSupported = () => true;
  updater.isUserWithinRollout = () => true;
  const requests = [];
  const tags = feedTags || ["v1.5.3-alpha.1", "v1.5.2-beta.2", `v${stableVersion}`];
  const provider = new GitHubProvider({ provider: "github", owner: "owner", repo: "repo" }, updater, {
    platform,
    executor: { request: async ({ path }) => {
      requests.push(path);
      if (path.endsWith(".atom")) return `<feed>${tags.map((tag) => `<entry><title>${tag}</title><link href="https://github.com/owner/repo/releases/tag/${tag}"/><content>Notes</content></entry>`).join("")}</feed>`;
      if (path.endsWith("/latest")) return JSON.stringify({ tag_name: `v${stableVersion}` });
      const tag = path.match(/\/download\/v([^/]+)\//)?.[1];
      assert.ok(tag, `Unexpected request ${path}`);
      if ((path.endsWith("/beta.yml") || path.endsWith("/beta-mac.yml")) && !tag.includes("-beta.") && !stableHasBetaManifest) throw new Error("404: legacy stable releases have no beta manifest");
      if (platform === "darwin") {
        return `version: ${tag}\nfiles:\n  - url: NavoPath-macOS-arm64.dmg\n    sha512: fixture\n    size: 100\n  - url: NavoPath-macOS-x64.dmg\n    sha512: fixture\n    size: 100\npath: NavoPath-macOS-arm64.dmg\nsha512: fixture\n`;
      }
      return `version: ${tag}\nfiles:\n  - url: NavoPath-Setup.exe\n    sha512: fixture\n    size: 100\npath: NavoPath-Setup.exe\nsha512: fixture\n`;
    } },
  });
  updater.checkForUpdates = async () => {
    const info = await provider.getLatestVersion();
    if (await updater.isUpdateAvailable(info)) updater.emit("update-available", info);
    else updater.emit("update-not-available", info);
  };
  const service = createDesktopUpdater({
    isPackaged: true, currentVersion, getUpdater: () => updater,
    confirmUpdate: async () => false, onState: () => {},
  });
  return { service, updater, requests };
}

test("real GitHub channel selection excludes prereleases by default and opts into beta.yml", async () => {
  const h = githubHarness("1.5.0");
  await h.service.check();
  assert.equal(h.service.getState().availableVersion, "1.5.1");
  assert.ok(h.requests.includes("/owner/repo/releases/download/v1.5.1/latest.yml"));
  await h.service.setAcceptBetaUpdates(true);
  await h.service.check();
  assert.equal(h.service.getState().availableVersion, "1.5.2-beta.2");
  assert.ok(h.requests.includes("/owner/repo/releases/download/v1.5.2-beta.2/beta.yml"));
  assert.equal(h.requests.some((request) => request.includes("alpha.yml")), false);
});

test("a Beta installation with opt-in off stays installed until a newer stable version exists", async () => {
  const h = githubHarness("1.5.2-beta.1");
  assert.equal(h.updater.allowPrerelease, true, "library infers prerelease from the installed version");
  await h.service.check();
  assert.equal(h.service.getState().status, "current");
  assert.equal(h.updater.allowDowngrade, false);
  assert.equal(h.updater.allowPrerelease, false);
  await h.service.setAcceptBetaUpdates(true);
  await h.service.check();
  assert.equal(h.service.getState().availableVersion, "1.5.2-beta.2");
  await h.service.setAcceptBetaUpdates(false);
  await h.service.check();
  assert.equal(h.service.getState().status, "current");
  const stable = githubHarness("1.5.2-beta.1", "1.5.2");
  await stable.service.check();
  assert.equal(stable.service.getState().availableVersion, "1.5.2");
});

test("Beta opt-in also accepts a newer stable release through its latest.yml manifest", async () => {
  const h = githubHarness("1.5.2-beta.1", "1.5.2", ["v1.5.2", "v1.5.2-beta.2"]);
  await h.service.setAcceptBetaUpdates(true);
  await h.service.check();
  assert.equal(h.service.getState().availableVersion, "1.5.2");
  // The provider first asks the Beta channel then falls back to latest.yml on
  // older stable releases that predate Beta channel assets.
  assert.ok(h.requests.includes("/owner/repo/releases/download/v1.5.2/beta.yml"));
  assert.ok(h.requests.includes("/owner/repo/releases/download/v1.5.2/latest.yml"));
});

test("Beta opt-in can upgrade from 1.7 to the first 2.0 prerelease", async () => {
  const h = githubHarness("1.7.0-beta.153", "1.6.3", ["v2.0.0-beta.1", "v1.7.0-beta.153", "v1.6.3"]);
  await h.service.check();
  assert.equal(h.service.getState().status, "current");
  await h.service.setAcceptBetaUpdates(true);
  await h.service.check();
  assert.equal(h.service.getState().availableVersion, "2.0.0-beta.1");
  assert.ok(h.requests.includes("/owner/repo/releases/download/v2.0.0-beta.1/beta.yml"));
});

test("both the previous stable and Beta 47 find the promoted 2.0.0 release", async () => {
  const tags = ["v2.0.0", "v2.0.0-beta.47", "v1.6.3"];
  for (const version of ["1.6.3", "2.0.0-beta.47"]) {
    for (const acceptsBeta of [false, true]) {
      const { service, requests } = githubHarness(version, "2.0.0", tags, true);
      if (acceptsBeta) await service.setAcceptBetaUpdates(true);
      await service.check();
      assert.equal(service.getState().availableVersion, "2.0.0");
      const channel = acceptsBeta ? "beta" : "latest";
      assert.ok(requests.includes(`/owner/repo/releases/download/v2.0.0/${channel}.yml`));
    }
  }
});

test("both the previous stable and 2.0.1 Beta 5 find the promoted 2.1.0 release", async () => {
  const tags = ["v2.1.0", "v2.0.1-beta.5", "v2.0.0"];
  for (const version of ["2.0.0", "2.0.1-beta.5"]) {
    for (const acceptsBeta of [false, true]) {
      const { service, requests } = githubHarness(version, "2.1.0", tags, true);
      if (acceptsBeta) await service.setAcceptBetaUpdates(true);
      await service.check();
      assert.equal(service.getState().availableVersion, "2.1.0");
      const channel = acceptsBeta ? "beta" : "latest";
      assert.ok(requests.includes(`/owner/repo/releases/download/v2.1.0/${channel}.yml`));
    }
  }
});

test("macOS GitHub channel selection reads latest-mac.yml by default and beta-mac.yml when opted in", async () => {
  const h = githubHarness("2.1.0", "2.2.0", ["v2.2.0-beta.7", "v2.2.0"], true, "darwin");
  await h.service.check();
  assert.equal(h.service.getState().availableVersion, "2.2.0");
  assert.ok(h.requests.includes("/owner/repo/releases/download/v2.2.0/latest-mac.yml"));
  const beta = githubHarness("2.2.0-beta.6", "2.1.0", ["v2.2.0-beta.7", "v2.1.0"], true, "darwin");
  await beta.service.setAcceptBetaUpdates(true);
  await beta.service.check();
  assert.equal(beta.service.getState().availableVersion, "2.2.0-beta.7");
  assert.ok(beta.requests.includes("/owner/repo/releases/download/v2.2.0-beta.7/beta-mac.yml"));
});
