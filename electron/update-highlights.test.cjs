const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeUpdateHighlights } = require("./update-highlights.cjs");

test("plain bilingual update highlights are short, unique and safe for display", () => {
  const safe = normalizeUpdateHighlights({
    zh: ["【修复】加入\u202e 快捷键", "【修复】加入 快捷键", "[设置](https://example.com/private)", "保持对齐", "第4点"],
    en: ["<b>Fix</b>  [setting](https://example.com/private)", "![](https://example.com/image)", "long title ".repeat(25)],
  });
  assert.deepEqual(safe.zh, ["【修复】加入 快捷键", "设置", "保持对齐"]);
  assert.equal(safe.en[0], "Fix setting");
  assert.ok(safe.en[1].length <= 126 && safe.en[1].endsWith("…"));
  assert.equal(normalizeUpdateHighlights({zh:["没有英文"]}), null);
});

test("installed highlights must match the running version; malformed data stays silent", () => {
  const { readInstalledHighlights } = require("./update-highlights.cjs");
  const highlights = { zh: ["圆角"], en: ["Corner radius"] };
  const raw = JSON.stringify({ version: "2.0.0-beta.42", highlights });
  assert.deepEqual(readInstalledHighlights(raw, "2.0.0-beta.42"), highlights);
  assert.equal(readInstalledHighlights(raw, "2.0.0-beta.43"), null);
  assert.equal(readInstalledHighlights("{", "2.0.0-beta.42"), null);
});
