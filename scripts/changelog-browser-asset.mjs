import { deflateRawSync } from "node:zlib";

// Keep identical whitespace handling to the existing changelog browser reader.
export function compressChangelogBrowserSource(source) {
  const normalized = source.replace(/\r?\n(?:\r?\n)+/g, "\n").trim();
  return deflateRawSync(Buffer.from(normalized), { level: 9 });
}

export function encodeChangelogBrowserSource(source) {
  return compressChangelogBrowserSource(source).toString("base64");
}

export function buildChangelogBrowserModule(source) {
  const encoded = JSON.stringify(encodeChangelogBrowserSource(source));
  return 'import {inflateSync} from "fflate";' +
    `export default new TextDecoder().decode(inflateSync(Uint8Array.from(atob(${encoded}),char=>char.charCodeAt(0))));`;
}
