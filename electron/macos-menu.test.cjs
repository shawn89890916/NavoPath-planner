const test = require("node:test");
const assert = require("node:assert/strict");
const { buildMacApplicationMenu, buildMacManualDownloadUrl, createMacTrayImage } = require("./macos-menu.cjs");

test("buildMacManualDownloadUrl targets the universal macOS installer and rejects invalid versions", () => {
  assert.equal(
    buildMacManualDownloadUrl("2.2.0-beta.12", "arm64"),
    "https://github.com/shawn89890916/NavoPath-planner/releases/download/v2.2.0-beta.12/NavoPath-macOS-universal.dmg",
  );
  assert.equal(
    buildMacManualDownloadUrl("v2.2.0", "x64"),
    "https://github.com/shawn89890916/NavoPath-planner/releases/download/v2.2.0/NavoPath-macOS-universal.dmg",
  );
  assert.equal(
    buildMacManualDownloadUrl("../evil", "arm64"),
    "https://github.com/shawn89890916/NavoPath-planner/releases",
  );
});

test("buildMacApplicationMenu includes standard macOS Edit, App, and Window roles", () => {
  let shown = 0;
  const menu = buildMacApplicationMenu({ zh: true, productName: "NavoPath", onShowMainWindow: () => { shown += 1; } });
  const roles = menu.flatMap((section) => section.submenu.map((item) => item.role).filter(Boolean));
  for (const required of ["about", "quit", "undo", "redo", "cut", "copy", "paste", "selectAll", "minimize", "close"]) {
    assert.ok(roles.includes(required), `Missing macOS role: ${required}`);
  }
  const showItem = menu[3].submenu.find((item) => typeof item.click === "function");
  assert.ok(showItem);
  showItem.click();
  assert.equal(shown, 1);
});

test("createMacTrayImage creates 1x and 2x Retina menu bar representations", () => {
  const representations = [];
  const fakeNativeImage = {
    createEmpty() {
      return {
        addRepresentation(entry) { representations.push(entry); },
        isEmpty() { return representations.length === 0; },
      };
    },
  };
  const source = {
    isEmpty: () => false,
    resize: ({ width, height }) => ({ toPNG: () => Buffer.from(`${width}x${height}`) }),
  };
  createMacTrayImage(fakeNativeImage, source);
  assert.deepEqual(
    representations.map(({ scaleFactor, width, height }) => ({ scaleFactor, width, height })),
    [
      { scaleFactor: 1, width: 18, height: 18 },
      { scaleFactor: 2, width: 36, height: 36 },
    ],
  );
});
