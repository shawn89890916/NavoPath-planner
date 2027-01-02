const { normalizeUpdateHighlights } = require("./update-highlights.cjs");

function createDesktopUpdater({ isPackaged, currentVersion, currentHighlights, getUpdater, loadPublishedFeeds, onState, acceptBetaUpdates = false, persistAcceptBetaUpdates = () => {}, automaticChecks = true, persistAutomaticChecks = () => {}, manualDownloadOnly = false, openManualDownload = null, defer = setImmediate }) {
  let acceptsBeta = acceptBetaUpdates === true;
  let checksAutomatically = automaticChecks === true;
  const isManualDownload = Boolean(manualDownloadOnly);
  let state = {
    status: isPackaged ? "idle" : "unsupported",
    currentVersion,
    currentHighlights: normalizeUpdateHighlights(currentHighlights),
    availableVersion: "",
    highlights: null,
    progress: 0,
    manualDownload: isManualDownload,
    message: isPackaged ? "" : "Update checks are available in the installed desktop app.",
  };
  let configured = false;
  let checkPromise = null;
  let downloadPromise = null;
  let installScheduled = false;
  let installAfterDownload = false;
  let channelSwitchCount = 0;
  let discovering = false;

  function publish(patch) {
    state = { ...state, ...patch };
    onState(state);
    return state;
  }

  function fail() {
    installScheduled = false;
    installAfterDownload = false;
    return publish({ status: "error", message: "Could not check or install the update. Try again or open the official releases page." });
  }

  function configure() {
    if (!isPackaged || configured) return;
    const updater = getUpdater();
    configured = true;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    applyChannel(updater);
    updater.on("update-available", (info) => {
      if (!discovering) publish({ status: "available", availableVersion: info.version, highlights: normalizeUpdateHighlights(info.navoReleaseHighlights), progress: 0 });
    });
    updater.on("update-not-available", () => {
      if (!discovering) publish({ status: "current", availableVersion: "", highlights: null, progress: 0 });
    });
    updater.on("download-progress", (progress) => {
      publish({ status: "downloading", progress: Math.round(progress.percent || 0) });
    });
    updater.on("update-downloaded", (info) => {
      publish({ status: "downloaded", availableVersion: info.version, highlights: normalizeUpdateHighlights(info.navoReleaseHighlights) ?? (state.availableVersion === info.version ? state.highlights : null), progress: 100 });
    });
    updater.on("error", () => { if (!discovering) fail(); });
  }

  function applyChannel(updater) {
    // electron-updater defaults to prereleases when the installed app is a Beta.
    // Its channel setter also enables downgrades, so override both explicitly.
    updater.channel = acceptsBeta ? "beta" : "latest";
    updater.allowPrerelease = acceptsBeta;
    updater.allowDowngrade = false;
  }

  async function setAcceptBetaUpdates(enabled) {
    if (typeof enabled !== "boolean") throw new TypeError("Beta update preference must be a boolean.");
    // Never change providers midway through a check or background download.
    channelSwitchCount += 1;
    try {
      while (checkPromise || downloadPromise) await (checkPromise || downloadPromise);
      persistAcceptBetaUpdates(enabled);
      installAfterDownload = false;
      if (acceptsBeta === enabled) return acceptsBeta;
      acceptsBeta = enabled;
      if (configured) applyChannel(getUpdater());
      if (!installScheduled) publish({ status: isPackaged ? "idle" : "unsupported", availableVersion: "", highlights: null, progress: 0, message: state.message });
      return acceptsBeta;
    } finally {
      channelSwitchCount -= 1;
    }
  }

  function scheduleInstall() {
    if (state.status !== "downloaded" || installScheduled) return false;
    installScheduled = true;
    installAfterDownload = false;
    defer(() => {
      try {
        getUpdater().quitAndInstall(true, true);
      } catch (error) {
        fail(error);
      }
    });
    return true;
  }

  async function install() {
    if (isManualDownload) {
      if (state.status !== "available" || typeof openManualDownload !== "function") return false;
      try {
        await openManualDownload(state.availableVersion);
        return true;
      } catch (error) {
        fail(error);
        return false;
      }
    }
    if (state.status === "downloaded") return scheduleInstall();
    if (state.status === "available") {
      if (downloadPromise || installScheduled) return false;
      installAfterDownload = true;
      await downloadAvailable();
      if (channelSwitchCount === 0 && state.status === "downloaded" && installAfterDownload) {
        return scheduleInstall();
      }
      installAfterDownload = false;
      return false;
    }
    return false;
  }

  function downloadAvailable() {
    if (isManualDownload) return Promise.resolve(state);
    if (downloadPromise) return downloadPromise;
    if (state.status !== "available") return Promise.resolve(state);
    downloadPromise = (async () => {
      try {
        publish({ status: "downloading", progress: 0, message: "" });
        await getUpdater().downloadUpdate();
        if (state.status === "downloading") publish({ status: "available", progress: 0 });
        return state;
      } catch (error) {
        return fail(error);
      }
    })().finally(() => { downloadPromise = null; });
    return downloadPromise;
  }

  async function checkPublishedUpdates() {
    const updater = getUpdater();
    const feeds = await loadPublishedFeeds(acceptsBeta);
    const { gt } = require("semver");
    if (!feeds.some(feed => gt(feed.version, currentVersion))) {
      publish({ status: "current", availableVersion: "", highlights: null, progress: 0 });
      return;
    }
    discovering = true;
    try {
      for (const feed of feeds) {
        if (!gt(feed.version, currentVersion)) break;
        try {
          updater.setFeedURL({ provider: "generic", url: feed.url, channel: feed.channel, useMultipleRangeRequest: false });
          updater.channel = feed.channel;
          updater.allowDowngrade = false;
          const result = await updater.checkForUpdates();
          if (result?.updateInfo?.version !== feed.version) continue;
          if (result.isUpdateAvailable) {
            publish({ status: "available", availableVersion: feed.version,
              highlights: normalizeUpdateHighlights(result.updateInfo.navoReleaseHighlights), progress: 0 });
          } else {
            publish({ status: "current", availableVersion: "", highlights: null, progress: 0 });
          }
          return;
        } catch {
          // A published release can still have a broken manifest. Try the next
          // completed release without displaying the provider's raw error.
        }
      }
      fail();
    } finally {
      discovering = false;
    }
  }

  function check(manual = false) {
    if (!isPackaged || (!manual && !checksAutomatically)) return Promise.resolve(state);
    if (checkPromise) return checkPromise;
    if (downloadPromise) return downloadPromise;
    if (state.status === "downloading") return Promise.resolve(state);
    if (state.status === "downloaded") return Promise.resolve(state);
    if (state.status === "available" && !manual) return Promise.resolve(state);
    checkPromise = (async () => {
      try {
        configure();
        publish({ status: "checking", progress: 0, message: "" });
        if (loadPublishedFeeds) await checkPublishedUpdates();
        else await getUpdater().checkForUpdates();
        return state;
      } catch (error) {
        return fail(error);
      }
    })().finally(() => { checkPromise = null; });
    return checkPromise;
  }

  function setAutomaticUpdateChecks(enabled) {
    if (typeof enabled !== "boolean") throw new TypeError("Automatic update preference must be a boolean.");
    persistAutomaticChecks(enabled);
    checksAutomatically = enabled;
    return checksAutomatically;
  }

  return { getAutomaticUpdateChecks: () => checksAutomatically, setAutomaticUpdateChecks, getState: () => state, check, configure, install, getAcceptBetaUpdates: () => acceptsBeta, setAcceptBetaUpdates };
}

module.exports = { createDesktopUpdater };
