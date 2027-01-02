const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { createRendererPolicy, resolveDevAppUrl } = require("./renderer-security.cjs");

const localIndexPath = path.resolve("app", "dist", "index.html");
const localIndexUrl = pathToFileURL(localIndexPath).href;

test("accepts only loopback development servers", () => {
  assert.equal(resolveDevAppUrl("http://127.0.0.1:5173", { widget: 1 }).href, "http://127.0.0.1:5173/app?widget=1");
  assert.throws(() => resolveDevAppUrl("https://navopath.example.com"), /loopback/);
  assert.throws(() => resolveDevAppUrl(""), /required/);
});

test("trusts the packaged entry and configured local app route only", () => {
  const policy = createRendererPolicy({
    localIndexPath,
    devServerUrl: "http://localhost:5173",
  });

  assert.equal(policy.isTrustedUrl(`${localIndexUrl}?widget=1`), true);
  assert.equal(policy.isTrustedUrl(pathToFileURL(path.resolve("app", "dist", "other.html")).href), false);
  assert.equal(policy.isTrustedUrl("http://localhost:5173/app?widget=1"), true);
  assert.equal(policy.isTrustedUrl("http://localhost:5173/admin"), false);
  assert.equal(policy.isTrustedUrl("https://navopath.example.com/app"), false);
});

test("rejects IPC calls from navigated or unknown renderers", () => {
  const policy = createRendererPolicy({ localIndexPath });

  assert.doesNotThrow(() => policy.assertTrustedSender({ senderFrame: { url: localIndexUrl } }));
  assert.throws(
    () => policy.assertTrustedSender({ senderFrame: { url: "https://attacker.example/app" } }),
    /untrusted renderer/,
  );
  assert.throws(() => policy.assertTrustedSender(null), /untrusted renderer/);
});

test("blocks untrusted navigation and new windows", () => {
  const events = new Map();
  let windowOpenHandler;
  const external = [];
  const policy = createRendererPolicy({ localIndexPath });
  const win = {
    webContents: {
      on: (name, handler) => events.set(name, handler),
      setWindowOpenHandler: (handler) => { windowOpenHandler = handler; },
    },
  };
  policy.secureWindowNavigation(win, (url) => external.push(url));

  let prevented = false;
  events.get("will-navigate")({ preventDefault: () => { prevented = true; } }, "https://example.com");
  assert.equal(prevented, true);
  assert.deepEqual(windowOpenHandler({ url: "https://example.com" }), { action: "deny" });
  assert.deepEqual(external, ["https://example.com", "https://example.com"]);
});

test("opens the Update Settings release notes in the system browser from a packaged renderer", () => {
  const links = fs.readFileSync(path.resolve("src", "downloads.ts"), "utf8");
  const settings = fs.readFileSync(path.resolve("src", "components", "DesktopUpdateSettings.tsx"), "utf8");
  const href = links.match(/DESKTOP_RELEASES_URL = "([^"]+)"/)?.[1];
  assert.equal(href, "https://navopath.com/changelog");
  assert.match(settings, /href=\{DESKTOP_RELEASES_URL\}\s+target="_blank"\s+rel="noreferrer"/);
  const external = [];
  let open;
  createRendererPolicy({ localIndexPath }).secureWindowNavigation(
    { webContents: { on() {}, setWindowOpenHandler(handler) { open = handler; } } },
    (url) => external.push(url),
  );
  assert.deepEqual(open({ url: new URL(href, localIndexUrl).href }), { action: "deny" });
  assert.deepEqual(external, ["https://navopath.com/changelog"]);
});

test("runs installed desktop entries through a trusted utility-process bridge", () => {
  const preloadSource = fs.readFileSync(path.resolve("electron", "preload.cjs"), "utf8");
  const electronMainSource = fs.readFileSync(path.resolve("electron", "main.cjs"), "utf8");
  const hostSource = fs.readFileSync(path.resolve("electron", "extension-host.cjs"), "utf8");

  assert.doesNotMatch(preloadSource, /readExternalPluginEntry|plugins:readExternalEntry/);
  assert.doesNotMatch(electronMainSource, /readExternalPluginEntry|plugins:readExternalEntry/);
  assert.doesNotMatch(preloadSource + electronMainSource, /plugins:listExternal|listExternalPlugins/);
  for (const method of ["fetch", "read-official-package", "start", "invoke", "stop"]) {
    assert.match(preloadSource, new RegExp(`extensions:${method}`));
    assert.match(electronMainSource, new RegExp(`handleTrusted\\("extensions:${method}"`));
  }
  assert.match(hostSource, /utilityProcess\.fork/);
  assert.match(electronMainSource, /contextIsolation:\s*true/);
  assert.match(electronMainSource, /sandbox:\s*true/);
  assert.match(electronMainSource, /nodeIntegration:\s*false/);
});

test("does not expose retired local planner or direct AI IPC surfaces", () => {
  const preloadSource = fs.readFileSync(path.resolve("electron", "preload.cjs"), "utf8");
  const electronMainSource = fs.readFileSync(path.resolve("electron", "main.cjs"), "utf8");
  const retiredChannels = [
    "planner:getData",
    "planner:saveData",
    "planner:applyActions",
    "planner:resetSeed",
    "settings:get",
    "settings:save",
    "settings:selectBackgroundImage",
    "ai:chat",
  ];

  for (const channel of retiredChannels) {
    assert.doesNotMatch(preloadSource, new RegExp(channel.replace(":", "\\:")));
    assert.doesNotMatch(electronMainSource, new RegExp(channel.replace(":", "\\:")));
  }
});

test("never falls back to reversible plaintext authentication storage", () => {
  const electronMainSource = fs.readFileSync(path.resolve("electron", "main.cjs"), "utf8");
  const readAuthStorageSource = electronMainSource.slice(
    electronMainSource.indexOf("function readAuthStorage("),
    electronMainSource.indexOf("function writeAuthStorage("),
  );

  assert.doesNotMatch(electronMainSource, /stored\[key\]\s*=\s*`plain:/);
  assert.match(electronMainSource, /if \(!safeStorage\.isEncryptionAvailable\(\)\)/);
  assert.doesNotMatch(
    electronMainSource,
    /if \(!safeStorage\.isEncryptionAvailable\(\)\)\s*\{\s*delete stored\[key\]/,
  );
  assert.match(
    electronMainSource,
    /if \(!safeStorage\.isEncryptionAvailable\(\)\) return false;/,
  );
  assert.match(electronMainSource, /encryptedValue\s*=\s*`safe:/);
  assert.match(electronMainSource, /stored\[key\]\s*=\s*encryptedValue/);
  assert.doesNotMatch(readAuthStorageSource, /catch\s*\{\s*delete stored\[key\]/);
});
