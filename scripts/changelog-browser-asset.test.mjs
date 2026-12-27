import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "fflate";
import { buildChangelogBrowserModule, compressChangelogBrowserSource, encodeChangelogBrowserSource } from "./changelog-browser-asset.mjs";

test("browser changelog compression round trips the complete canonical bilingual text", () => {
  const source = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const normalized = source.replace(/\r?\n(?:\r?\n)+/g, "\n").trim();
  const rawBytes = compressChangelogBrowserSource(source);
  const decodedRaw = new TextDecoder().decode(inflateSync(new Uint8Array(rawBytes)));
  assert.equal(decodedRaw, normalized);
  const encoded = encodeChangelogBrowserSource(source);
  assert.ok(rawBytes.byteLength < Buffer.byteLength(encoded));
  const decoded = new TextDecoder().decode(inflateSync(Uint8Array.from(atob(encoded), char => char.charCodeAt(0))));
  assert.equal(decoded, normalized);
  assert.match(decoded, /# NavoPath 更新日志/);
  assert.match(decoded, /# NavoPath Changelog/);
  const module = buildChangelogBrowserModule(source);
  assert.ok(Buffer.byteLength(module) < Buffer.byteLength(decoded) * 0.65);
});
