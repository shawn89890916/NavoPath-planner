const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MAX_HIGHLIGHT_TOKENS,
  countHighlightTokens,
  normalizeUpdateHighlights,
  plainText,
  readInstalledHighlights,
} = require("./update-highlights.cjs");

test("plain bilingual update highlights are short, unique and safe for display", () => {
  const safe = normalizeUpdateHighlights({
    zh: ["【修复】加入\u202e 快捷键", "【修复】加入 快捷键", "[设置](https://example.com/private)", "保持对齐", "第4点"],
    en: ["<b>Fix</b>  [setting](https://example.com/private)", "![](https://example.com/image)", "long title ".repeat(25)],
  });
  assert.deepEqual(safe.zh, ["【修复】加入 快捷键", "设置", "保持对齐"]);
  assert.equal(safe.en[0], "Fix setting");
  assert.ok(countHighlightTokens(safe.en[1]) <= MAX_HIGHLIGHT_TOKENS && safe.en[1].endsWith("…"));
  assert.deepEqual(normalizeUpdateHighlights(safe), safe);
  assert.equal(normalizeUpdateHighlights({ zh: ["没有英文"] }), null);
});

test("enforces 20-token cap cleanly on Chinese and English token boundaries", () => {
  const exactZh = "修复日历视图拖拽调整任务时长时的错位问题";
  assert.equal(countHighlightTokens(exactZh), 20);
  assert.equal(plainText(exactZh), exactZh);

  const longZh = "全面重构对话框为单一无描边画布与浮起输入舱并优化明暗双色对比度";
  assert.ok(countHighlightTokens(longZh) > MAX_HIGHLIGHT_TOKENS);
  const trimmedZh = plainText(longZh);
  assert.ok(countHighlightTokens(trimmedZh) <= MAX_HIGHLIGHT_TOKENS);
  assert.ok(trimmedZh.endsWith("…"));
  assert.equal(plainText(trimmedZh), trimmedZh);

  const exactEn = Array.from({ length: 20 }, (_, i) => `word${i + 1}`).join(" ");
  assert.equal(countHighlightTokens(exactEn), 20);
  assert.equal(plainText(exactEn), exactEn);

  const longEn = Array.from({ length: 25 }, (_, i) => `token${i + 1}`).join(" ");
  const trimmedEn = plainText(longEn);
  assert.equal(countHighlightTokens(trimmedEn), 20);
  assert.equal(trimmedEn.endsWith("token19…"), true);
  assert.equal(plainText(trimmedEn), trimmedEn);
});

test("installed highlights must match the running version; malformed data stays silent", () => {
  const highlights = { zh: ["圆角"], en: ["Corner radius"] };
  const raw = JSON.stringify({ version: "2.0.0-beta.42", highlights });
  assert.deepEqual(readInstalledHighlights(raw, "2.0.0-beta.42"), highlights);
  assert.equal(readInstalledHighlights(raw, "2.0.0-beta.43"), null);
  assert.equal(readInstalledHighlights("{", "2.0.0-beta.42"), null);
});
