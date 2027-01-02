const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createDesktopUpdater } = require("./desktop-updater.cjs");

function harness(options = {}) {
  const updater = new EventEmitter();
  const calls = { checks: 0, downloads: 0, installs: [], deferred: [], states: [] };
  updater.checkForUpdates = async () => {
    calls.checks++;
    if (options.check) return options.check(updater);
    updater.emit("update-available", { version: "1.4.8" });
  };
  updater.setFeedURL = (feed) => { updater.feed = feed; };
  updater.downloadUpdate = async () => {
    calls.downloads++;
    if (options.download) return options.download(updater);
    updater.emit("download-progress", { percent: 42.2 });
    updater.emit("update-downloaded", { version: "1.4.8" });
  };
  updater.quitAndInstall = (...args) => calls.installs.push(args);
  const service = createDesktopUpdater({
    isPackaged: options.isPackaged ?? true,
    currentVersion: "1.4.7",
    acceptBetaUpdates: options.acceptBetaUpdates,
    persistAcceptBetaUpdates: options.persistAcceptBetaUpdates,
    automaticChecks: options.automaticChecks,
    persistAutomaticChecks: options.persistAutomaticChecks,
    getUpdater: () => updater,
    loadPublishedFeeds: options.loadPublishedFeeds,
    onState: (state) => calls.states.push(state),
    defer: (callback) => calls.deferred.push(callback),
  });
  return { service, updater, calls, flush: () => calls.deferred.splice(0).forEach((callback) => callback()) };
}

test("Beta updates require an explicit opt-in, even with updater prerelease defaults", async () => {
  const h = harness();
  h.updater.allowPrerelease = true;
  h.updater.allowDowngrade = true;
  h.service.configure();
  assert.equal(h.service.getAcceptBetaUpdates(), false);
  assert.equal(h.updater.channel, "latest");
  assert.equal(h.updater.allowPrerelease, false);
  assert.equal(h.updater.allowDowngrade, false);
  await h.service.setAcceptBetaUpdates(true);
  assert.equal(h.updater.channel, "beta");
  assert.equal(h.updater.allowPrerelease, true);
  assert.equal(h.updater.allowDowngrade, false);
  await h.service.setAcceptBetaUpdates(false);
  assert.equal(h.updater.channel, "latest");
  assert.equal(h.updater.allowPrerelease, false);
});

test("persisted device opt-in is applied before the startup check", async () => {
  const h = harness({ acceptBetaUpdates: true, check: (updater) => {
    assert.equal(updater.channel, "beta");
    assert.equal(updater.allowPrerelease, true);
    assert.equal(updater.allowDowngrade, false);
    updater.emit("update-not-available");
  } });
  await h.service.check();
  assert.equal(h.calls.checks, 1);
});

test("preference persistence errors keep the current channel and reject invalid IPC values", async () => {
  const h = harness({ persistAcceptBetaUpdates: () => { throw new Error("disk unavailable"); } });
  h.service.configure();
  await assert.rejects(h.service.setAcceptBetaUpdates(true), /disk unavailable/);
  await assert.rejects(h.service.setAcceptBetaUpdates("true"), /boolean/);
  assert.equal(h.updater.channel, "latest");
  assert.equal(h.service.getAcceptBetaUpdates(), false);
});

test("changing channels waits for an in-flight check and download, then clears the downloaded update", async () => {
  let finishCheck;
  let finishDownload;
  const h = harness({
    acceptBetaUpdates: true,
    check: (updater) => new Promise((resolve) => {
      finishCheck = () => { updater.emit("update-available", { version: "1.5.2-beta.1" }); resolve(); };
    }),
    download: (updater) => new Promise((resolve) => {
      finishDownload = () => { updater.emit("update-downloaded", { version: "1.5.2-beta.1" }); resolve(); };
    }),
  });
  const checking = h.service.check();
  assert.equal(h.updater.channel, "beta");
  finishCheck();
  await checking;
  assert.equal(h.service.getState().status, "available");
  assert.equal(h.calls.downloads, 0);

  const installing = h.service.install();
  const changing = h.service.setAcceptBetaUpdates(false);
  await new Promise(setImmediate);
  assert.equal(h.service.getState().status, "downloading");
  assert.equal(h.updater.channel, "beta");
  finishDownload();
  await Promise.all([installing, changing]);
  assert.equal(h.updater.channel, "latest");
  assert.equal(h.service.getState().availableVersion, "");
  assert.equal(h.service.getState().status, "idle");
  assert.equal(h.calls.deferred.length, 0);
});

for (const manual of [false, true]) {
  test(`${manual ? "manual" : "automatic"} check stops at available and install downloads then restarts automatically`, async () => {
    const h = harness();
    await h.service.check(manual);
    assert.equal(h.calls.checks, 1);
    assert.equal(h.calls.downloads, 0);
    assert.deepEqual(h.calls.states.map((state) => state.status), ["checking", "available"]);
    assert.equal(h.calls.deferred.length, 0);
    assert.equal(h.calls.installs.length, 0);

    // Subsequent automatic check while already available does not re-check or auto-download
    await h.service.check(false);
    assert.equal(h.calls.checks, 1);
    assert.equal(h.calls.downloads, 0);

    assert.equal(await h.service.install(), true);
    assert.equal(await h.service.install(), false);
    assert.equal(h.calls.downloads, 1);
    assert.deepEqual(h.calls.states.map((state) => state.status), ["checking", "available", "downloading", "downloading", "downloaded"]);
    assert.equal(h.calls.states[3].progress, 42);
    assert.equal(h.calls.installs.length, 0);
    h.flush();
    assert.deepEqual(h.calls.installs, [[true, true]]);
    assert.equal(h.updater.autoDownload, false);
    assert.equal(h.updater.autoInstallOnAppQuit, false);
  });
}

test("install refuses before an update is known, and downloads then cancels auto-restart if update-downloaded never fires", async () => {
  const h = harness({
    check: (updater) => updater.emit("update-available", { version: "1.4.8" }),
    download: () => {},
  });
  assert.equal(await h.service.install(), false);
  await h.service.check();
  assert.equal(h.service.getState().status, "available");
  assert.equal(await h.service.install(), false);
  assert.equal(h.calls.downloads, 1);
  assert.equal(h.service.getState().status, "available");
  assert.equal(h.calls.deferred.length, 0);
});

test("overlapping automatic and manual checks share one check without auto-downloading", async () => {
  let finishCheck;
  const h = harness({ check: (updater) => new Promise((resolve) => {
    finishCheck = () => { updater.emit("update-available", { version: "1.4.8" }); resolve(); };
  }) });
  const first = h.service.check();
  const second = h.service.check(true);
  assert.equal(first, second);
  finishCheck();
  await Promise.all([first, second]);
  assert.equal(h.calls.checks, 1);
  assert.equal(h.calls.downloads, 0);
  assert.equal(await h.service.install(), true);
  h.flush();
  assert.equal(h.calls.downloads, 1);
  assert.equal(h.calls.installs.length, 1);
});

test("repeated checks during an active user-initiated download share the download", async () => {
  let finishDownload;
  const h = harness({
    download: (updater) => new Promise((resolve) => {
      finishDownload = () => { updater.emit("update-downloaded", { version: "1.4.8" }); resolve(); };
    }),
  });
  await h.service.check(false);
  assert.equal(h.calls.downloads, 0);
  const installing = h.service.install();
  await new Promise(setImmediate);
  assert.equal(h.service.getState().status, "downloading");
  const second = h.service.check(true);
  assert.equal(h.calls.downloads, 1);
  finishDownload();
  const [installOk] = await Promise.all([installing, second]);
  assert.equal(installOk, true);
  assert.equal(h.service.getState().status, "downloaded");
  h.flush();
  assert.equal(h.calls.installs.length, 1);
});

test("current versions stay quiet", async () => {
  const h = harness({ check: (updater) => updater.emit("update-not-available") });
  await h.service.check(true);
  assert.equal(h.service.getState().status, "current");
  assert.equal(h.calls.downloads, 0);
});

test("unpackaged development never loads or configures the updater", async () => {
  const h = harness({ isPackaged: false });
  h.service.configure();
  await h.service.check(true);
  assert.equal(h.service.getState().status, "unsupported");
  assert.equal(h.calls.checks, 0);
  assert.equal(h.updater.listenerCount("update-available"), 0);
});

test("failed check can be retried", async () => {
  const h = harness({ check: () => { throw new Error("offline"); } });
  await h.service.check();
  assert.equal(h.service.getState().status, "error");
  assert.equal(h.service.getState().message, "Could not check or install the update. Try again or open the official releases page.");
  await h.service.check(true);
  assert.equal(h.calls.checks, 2);
});

test("download rejection never installs and a manual retry checks again", async () => {
  let reject = true;
  const h = harness({ download: (updater) => {
    if (reject) throw new Error("download failed");
    updater.emit("update-downloaded", { version: "1.4.8" });
  } });
  await h.service.check(true);
  assert.equal(h.service.getState().status, "available");
  assert.equal(await h.service.install(), false);
  assert.equal(h.service.getState().status, "error");
  assert.equal(h.calls.deferred.length, 0);
  reject = false;
  await h.service.check(true);
  assert.equal(await h.service.install(), true);
  h.flush();
  assert.equal(h.calls.checks, 2);
  assert.equal(h.calls.installs.length, 1);
});

test("an updater error event without a verified download never installs", async () => {
  const h = harness({ download: (updater) => updater.emit("error", new Error("checksum mismatch")) });
  await h.service.check(true);
  assert.equal(h.service.getState().status, "available");
  assert.equal(await h.service.install(), false);
  assert.equal(h.service.getState().status, "error");
  assert.equal(h.service.getState().message, "Could not check or install the update. Try again or open the official releases page.");
  h.flush();
  assert.equal(h.calls.installs.length, 0);
});

test("resolving a download without update-downloaded reverts to available and never installs", async () => {
  let missingEvent = true;
  const h = harness({ download: (updater) => {
    if (!missingEvent) updater.emit("update-downloaded", { version: "1.4.8" });
  } });
  await h.service.check(true);
  assert.equal(h.service.getState().status, "available");
  assert.equal(await h.service.install(), false);
  assert.equal(h.service.getState().status, "available");
  assert.equal(h.calls.deferred.length, 0);
  missingEvent = false;
  assert.equal(await h.service.install(), true);
  assert.equal(h.service.getState().status, "downloaded");
  h.flush();
  assert.equal(h.calls.installs.length, 1);
});

test("installer errors are visible and permit a retry", async () => {
  const h = harness();
  h.updater.quitAndInstall = () => { throw new Error("installer unavailable"); };
  await h.service.check(true);
  assert.equal(await h.service.install(), true);
  h.flush();
  assert.equal(h.service.getState().status, "error");
  assert.equal(h.service.getState().message, "Could not check or install the update. Try again or open the official releases page.");
  h.updater.quitAndInstall = (...args) => h.calls.installs.push(args);
  await h.service.check(true);
  assert.equal(await h.service.install(), true);
  h.flush();
  assert.equal(h.calls.installs.length, 1);
});

test("keeps only valid bilingual highlights and drops them when unavailable or legacy", async () => {
  let state = 0;
  const h = harness({
    check: (u) => {
      if (++state === 1) u.emit("update-available", { version: "1.4.8", navoReleaseHighlights: { zh: ["新功能"], en: ["New feature"] } });
      else if (state === 2) u.emit("update-not-available");
      else u.emit("update-available", { version: "1.4.9", releaseNotes: "<script>untrusted</script>" });
    },
    download: (u) => {
      if (state === 1) u.emit("update-downloaded", { version: "1.4.8" });
      else if (state === 3) u.emit("update-downloaded", { version: "1.4.9", releaseNotes: "<script>untrusted</script>" });
    },
  });
  await h.service.check();
  assert.equal(h.service.getState().status, "available");
  assert.deepEqual(h.service.getState().highlights, { zh: ["新功能"], en: ["New feature"] });

  await h.service.setAcceptBetaUpdates(true);
  await h.service.check();
  assert.equal(h.service.getState().highlights, null);

  await h.service.check();
  assert.equal(h.service.getState().status, "available");
  assert.equal(h.service.getState().highlights, null);
});

test("manualDownloadOnly mode leaves available status and opens external installer only on install", async () => {
  const opened = [];
  const updater = new EventEmitter();
  let downloaded = 0;
  let installed = 0;
  updater.checkForUpdates = async () => {
    updater.emit("update-available", { version: "2.2.0-beta.7", navoReleaseHighlights: { zh: ["支持 macOS"], en: ["macOS support"] } });
  };
  updater.downloadUpdate = async () => { downloaded += 1; };
  updater.quitAndInstall = () => { installed += 1; };
  const service = createDesktopUpdater({
    isPackaged: true,
    currentVersion: "2.2.0-beta.6",
    manualDownloadOnly: true,
    openManualDownload: async (version) => { opened.push(version); },
    getUpdater: () => updater,
    onState: () => {},
  });
  assert.equal(await service.install(), false);
  await service.check(true);
  assert.equal(service.getState().manualDownload, true);
  assert.equal(service.getState().status, "available");
  assert.deepEqual(opened, []);
  assert.equal(await service.install(), true);
  assert.deepEqual(opened, ["2.2.0-beta.7"]);
  assert.equal(downloaded, 0);
  assert.equal(installed, 0);
});

test("turning off automatic update checks does not disable manual checks", async () => {
  const stored = [];
  const h = harness({ persistAutomaticChecks: value => stored.push(value) });
  assert.equal(h.service.getAutomaticUpdateChecks(), true);
  assert.equal(h.service.setAutomaticUpdateChecks(false), false);
  await h.service.check();
  assert.equal(h.calls.checks, 0);
  assert.equal(h.calls.downloads, 0);
  await h.service.check(true);
  assert.equal(h.calls.checks, 1);
  assert.equal(h.calls.downloads, 0);
  assert.equal(h.service.getState().status, "available");
  assert.equal(h.service.setAutomaticUpdateChecks(true), true);
  await h.service.check();
  assert.equal(h.calls.checks, 1);
  assert.deepEqual(stored, [false, true]);
  assert.throws(() => h.service.setAutomaticUpdateChecks("false"), /boolean/);
});

test("automatic and manual checks both wait for explicit install before downloading", async () => {
  let resolve;
  const h = harness({ check: updater => new Promise(done => {
    resolve = () => { updater.emit("update-available", { version: "1.4.8" }); done(); };
  }) });
  const checking = h.service.check();
  h.service.setAutomaticUpdateChecks(false);
  resolve();
  await checking;
  assert.equal(h.calls.downloads, 0);
  assert.equal(h.service.getState().status, "available");
  assert.equal(await h.service.install(), true);
  assert.equal(h.calls.downloads, 1);
  assert.equal(h.service.getState().status, "downloaded");
  h.flush();
  assert.deepEqual(h.calls.installs, [[true, true]]);
});


test("published updater skips missing and wrong manifests without presenting or downloading them", async () => {
  const feeds = ["1.4.10", "1.4.9", "1.4.8"].map(version => ({ version, channel: "latest", url: "https://example.test/" + version + "/" }));
  const h = harness({ loadPublishedFeeds: async () => feeds, check: updater => {
    if (updater.feed.url.includes("1.4.10")) {
      updater.emit("error", new Error("private stack"));
      throw new Error("404");
    }
    const info = { version: updater.feed.url.includes("1.4.9") ? "9.9.9" : "1.4.8" };
    updater.emit("update-available", info);
    return { updateInfo: info, isUpdateAvailable: true };
  } });
  await h.service.check(true);
  assert.equal(h.calls.checks, 3);
  assert.equal(h.calls.downloads, 0);
  assert.deepEqual(h.calls.states.filter(s => s.status === "available").map(s => s.availableVersion), ["1.4.8"]);
  assert.ok(!h.calls.states.some(s => s.message.includes("private stack")));
  assert.equal(h.updater.allowDowngrade, false);
});
