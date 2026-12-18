import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "fflate";
import { buildChangelogBrowserModule, encodeChangelogBrowserSource } from "./changelog-browser-asset.mjs";

test("browser changelog compression round trips the complete canonical bilingual text", () => {
  const source = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const encoded = encodeChangelogBrowserSource(source);
  const decoded = new TextDecoder().decode(inflateSync(Uint8Array.from(atob(encoded), char => char.charCodeAt(0))));
  assert.equal(decoded, source.replace(/\r?\n(?:\r?\n)+/g, "\n").trim());
  assert.match(decoded, /# NavoPath 更新日志/);
  assert.match(decoded, /# NavoPath Changelog/);
  const module = buildChangelogBrowserModule(source);
  assert.ok(Buffer.byteLength(module) < Buffer.byteLength(decoded) * 0.65);
});
