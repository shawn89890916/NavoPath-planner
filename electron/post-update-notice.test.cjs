const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { takePostUpdateNotice } = require("./post-update-notice.cjs");

const highlights = { zh: ["更新亮点"], en: ["Release highlights"] };
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "navo-post-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const profileFile = path.join(dir, "profile");
  const installerFile = path.join(dir, "installer");
  return {
    installer: value => fs.writeFileSync(installerFile, value),
    open: (version, notes = highlights) => takePostUpdateNotice({ version, highlights: notes, profileFile, installerFile }),
  };
}

test("a real installed upgrade from before this feature is claimed once across restarts", t => {
  const h = fixture(t);
  h.installer("2.0.0-beta.42|2.0.0-beta.43");
  assert.deepEqual(h.open("2.0.0-beta.43"), { version: "2.0.0-beta.43", highlights });
  assert.equal(h.open("2.0.0-beta.43"), null);
  assert.equal(h.open("2.0.0-beta.42"), null);
  assert.equal(h.open("2.0.0-beta.43"), null);
});

test("fresh install is quiet; later upgrades compare semantic version rather than text", t => {
  const h = fixture(t);
  assert.equal(h.open("2.0.0-beta.9"), null);
  assert.deepEqual(h.open("2.0.0-beta.10"), { version: "2.0.0-beta.10", highlights });
  assert.equal(h.open("2.0.0-beta.10"), null);
  assert.deepEqual(h.open("2.0.0"), { version: "2.0.0", highlights });
  assert.equal(h.open("2.0.0-beta.99"), null);
});

test("installer marker must refer to this version and represent an upgrade", t => {
  for (const value of ["junk|2.0.0-beta.43", "2.0.0-beta.42|2.0.0-beta.44", "2.0.0|2.0.0-beta.43", "2.0.0-beta.43|2.0.0-beta.43"]) {
    const h = fixture(t);
    h.installer(value);
    assert.equal(h.open("2.0.0-beta.43"), null);
  }
});

test("no dialog when there are no matching packaged highlights", t => {
  const h = fixture(t);
  h.installer("2.0.0-beta.42|2.0.0-beta.43");
  assert.equal(h.open("2.0.0-beta.43", null), null);
});
