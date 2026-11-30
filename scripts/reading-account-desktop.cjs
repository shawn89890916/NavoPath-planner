const { createServer } = require("node:http");
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

async function serveLab() {
  const fixtureFile = process.argv[2];
  if (!fixtureFile) throw Error("Expected the isolated PostgREST fixture");
  const { api, account, token } = JSON.parse(await fs.readFile(fixtureFile, "utf8"));
  const backend = new URL(api);
  if (backend.protocol !== "http:" || backend.hostname !== "127.0.0.1" || backend.username || backend.password
    || backend.pathname !== "/") throw Error("The Reading lab requires a loopback PostgREST server");
  const { createServer: createVite } = await import("vite");
  const { PLUGIN_RELEASE_CATALOG_URL } = await import("../src/extensions/previewCatalogV2.ts");
  const { buildPreviewCatalog } = await import("./build-plugin-preview.mjs");
  const first = await buildPreviewCatalog(new URL(".", PLUGIN_RELEASE_CATALOG_URL).href, ["reading"]);
  const pkg = JSON.parse(first.artifacts[0].data);
  const [major, minor, patch] = pkg.manifest.version.split(".").map(Number);
  pkg.manifest.version = [major, minor, patch + 1].join(".");
  const data = JSON.stringify(pkg, null, 2) + "\n";
  const hash = createHash("sha256").update(data).digest("hex");
  const filename = "packages-v2/reading-" + pkg.manifest.version + "-" + hash + ".navopackage.json";
  const second = {
    catalog: { version: 2, packages: [{ manifest: pkg.manifest, sha256: hash, downloadUrl: new URL(filename, PLUGIN_RELEASE_CATALOG_URL).href }] },
    artifacts: [{ filename, data }],
  };
  const versions = [first, second];
  const vite = await createVite({ root: path.resolve(__dirname, ".."), appType: "custom", configFile: false,
    logLevel: "error", server: { middlewareMode: true, hmr: false } });
  const page = '<!doctype html><meta charset="utf-8"><div></div><script type="module">import {prepareReadingAccount} from "/scripts/reading-account-browser.mjs"; try { await prepareReadingAccount(); } catch(e) {window.readingFixtureError=String(e?.stack||e);}</script>';
  const server = createServer(async (request, response) => {
    const requestUrl = new URL(request.url, "http://127.0.0.1");
    if (requestUrl.pathname === "/__reading_test") {
      response.setHeader("Content-Type", "text/html");
      response.end(page);
    } else if (requestUrl.pathname === "/__reading_fixture") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ versions, account, token }));
    } else if (requestUrl.pathname.startsWith("/rest/v1/")) {
      try {
        const rest = requestUrl.pathname.slice("/rest/v1".length);
        const parts = [];
        for await (const chunk of request) parts.push(chunk);
        const headers = { authorization: "Bearer " + token };
        for (const key of ["accept", "content-type", "prefer"]) if (request.headers[key]) headers[key] = request.headers[key];
        const upstream = await fetch(backend.origin + rest + requestUrl.search, {
          method: request.method, headers,
          body: request.method === "GET" || request.method === "HEAD" ? undefined : Buffer.concat(parts),
          signal: AbortSignal.timeout(10000),
        });
        response.statusCode = upstream.status;
        const type = upstream.headers.get("content-type");
        if (type) response.setHeader("Content-Type", type);
        response.end(Buffer.from(await upstream.arrayBuffer()));
      } catch { response.statusCode = 502; response.end("No response from the isolated database"); }
    } else vite.middlewares(request, response);
  });
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "navopath-reading-two-clients-"));
  try {
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    const url = "http://127.0.0.1:" + server.address().port + "/__reading_test";
    await new Promise((resolve, reject) => {
      const child = spawn(require("electron"), [__filename], { windowsHide: true, stdio: "inherit",
        env: { ...process.env, NAVOPATH_READING_TEST_URL: url, NAVOPATH_READING_TEST_PROFILE: profile,
          NAVOPATH_READING_TEST_VERSIONS: versions.map(item => item.catalog.packages[0].manifest.version).join(",") } });
      const timeout = setTimeout(() => child.kill(), 120000);
      child.once("error", err => { clearTimeout(timeout); reject(err); });
      child.once("close", code => { clearTimeout(timeout); if (code === 0) resolve(); else reject(Error("Desktop Reading lab exited with " + code)); });
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await vite.close();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

async function exerciseDesktop() {
  const { app, BrowserWindow } = require("electron");
  const { NAVOPATH_READING_TEST_URL: url, NAVOPATH_READING_TEST_PROFILE: profile, NAVOPATH_READING_TEST_VERSIONS: versions } = process.env;
  assert(url?.startsWith("http://127.0.0.1:") && path.basename(profile).startsWith("navopath-reading-two-clients-"));
  const [first, second] = versions.split(",");
  app.setPath("userData", profile);
  app.commandLine.appendSwitch("disable-background-networking");
  await app.whenReady();
  async function waitFor(test, label) {
    const until = Date.now() + 15000;
    do {
      if (await test()) return;
      await delay(80);
    } while (Date.now() < until);
    throw Error(label);
  }
  async function client(name, cloud = false) {
    const win = new BrowserWindow({ show: false, webPreferences: { partition: "persist:" + name, contextIsolation: true,
      sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
    const query = "?plugin-runtime-v2-account-lab=1" + (cloud ? "&cloud=1" : "");
    await win.loadURL(url + query);
    await waitFor(async () => {
      const status = await win.webContents.executeJavaScript("({ready:!!window.readingAccountFixture,error:window.readingFixtureError})");
      if (status.error) throw Error(status.error);
      return status.ready;
    }, "No Reading fixture for " + name);
    return { win, call: (method, ...args) => win.webContents.executeJavaScript("window.readingAccountFixture." + method + "(" + args.map(a => JSON.stringify(a)).join(",") + ")") };
  }
  const a = await client("reading-a"), b = await client("reading-b"), cloud = await client("reading-cloud", true);
  assert.notEqual(a.win.webContents.session, b.win.webContents.session);
  assert.equal((await cloud.call("state")).version, "1.0.0");
  assert.equal((await cloud.call("state")).accountMode, null);
  assert.equal(await cloud.call("hasSettingButton", "Move to V2"), false);
  assert.equal((await a.call("state")).version, "1.0.0");
  assert.equal((await b.call("state")).accountMode, "eligible");
  await waitFor(() => a.call("hasSettingButton", "Move to V2"), "The account migration control did not appear");
  await a.call("clickSettingButton", "Move to V2");
  assert.equal((await a.call("state")).accountMode, "eligible");
  await a.call("clickSettingButton", "Confirm migration");
  await waitFor(async () => (await a.call("state")).accountMode === "migrated", "Reading Settings did not migrate the account");
  await b.call("refresh");
  assert.equal((await b.call("state")).version, null);
  await a.call("install");
  await a.call("toggle", true);
  await b.call("focus");
  await waitFor(async () => (await b.call("state")).running, "Device B did not enable Reading").catch(async error => {
    throw new Error(error.message + ": " + JSON.stringify([await a.call("state"), await b.call("state")]));
  });
  await b.call("saveOtherSettings");
  assert.equal((await b.call("state")).legacyProtocol, 1);
  await b.call("openShelf");
  await waitFor(() => b.call("canAddBook"), "Migrated book library is not writable");
  await b.call("clickAddBook");
  await waitFor(() => b.call("editing"), "The Reading editor did not open");
  const title = "Book created through account V2";
  await b.call("saveBook", title);
  await waitFor(async () => (await b.call("state")).text.includes(title), "The V2 book was not written");

  const localTitle = "Reading edit queued during network loss";
  await waitFor(() => b.call("canAddBook"), "The Reading shelf did not finish its first save");
  await b.call("clickAddBook");
  await waitFor(() => b.call("editing"), "The editor did not open for the offline test");
  await b.call("setOfflineV2Write", true);
  await b.call("saveBook", localTitle);
  await waitFor(async () => (await b.call("state")).text.includes("Offline changes pending"), "The V2 update did not queue locally");
  await b.call("clickSettingButton", "Restore V1 library");
  await b.call("clickSettingButton", "Confirm restore");
  await waitFor(async () => (await b.call("state")).currentError.includes("Resolve pending"), "Rollback accepted this device's pending edit");

  await b.call("toggle", false);
  await a.call("refresh");
  assert.equal((await a.call("state")).enabled, false);
  await a.call("update");
  await b.call("refresh");
  assert.equal((await b.call("state")).version, second);
  assert.equal((await b.call("state")).previous, first);
  assert.equal((await b.call("state")).enabled, false);
  await b.call("rollbackPackage");
  await a.call("refresh");
  assert.equal((await a.call("state")).version, first);

  await b.call("uninstall");
  await assert.rejects(a.call("toggle", true));
  await waitFor(async () => (await a.call("state")).version === null, "Stale enable did not reconcile after account uninstall");
  await a.call("clickSettingButton", "Restore V1 library");
  assert.equal((await a.call("state")).accountMode, "migrated");
  await a.call("clickSettingButton", "Confirm restore");
  await waitFor(async () => (await a.call("state")).accountMode === "rolled_back", "Reading Settings did not restore V1");
  const restored = await a.call("restoredLibrary");
  assert(restored.books.some(book => book.title === title));
  await b.call("refresh");
  assert.equal((await b.call("state")).version, "1.0.0");
  assert.equal((await b.call("state")).running, false);
  assert(!restored.books.some(book => book.title === localTitle));
  await b.call("setOfflineV2Write", false);
  await waitFor(() => b.call("hasSettingButton", "Export local edits"), "The rolled-back client cannot export its local draft");
  const recoveredDraft = await b.call("captureRecovery");
  assert(recoveredDraft.command.value.books.some(book => book.title === localTitle));
  for (const client of [a, b, cloud]) await client.call("shutdown");
  console.log("Reading account Electron: " + JSON.stringify({ isolatedSessions: 2, cloudGate: true, installed: first, updated: second,
    rollbackPackage: first, settingsCutover: true, settingsDataRollback: true, pendingRollbackBlocked: true, exportedLocalDraft: true, preservedDisabled: true, staleEnableBlocked: true, v2BookRestoredToV1: true, legacyPreferencesPreserved: true }));
}

if (process.versions.electron) {
  exerciseDesktop().then(() => require("electron").app.exit(0), error => {
    console.error(error);
    require("electron").app.exit(1);
  });
} else serveLab().catch(error => { console.error(error); process.exitCode = 1; });
