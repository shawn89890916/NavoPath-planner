import assert from "node:assert/strict";
import test from "node:test";
import type { Connection, PinnedNetwork } from "../extension-download/pinned-http.ts";
import { AiGatewayError } from "./gateway.ts";
import { createPinnedAiFetch, validateAiProviderBaseUrl } from "./network.ts";

function makeNetwork(response: string, onClose?: (ip: string, tlsHost: string, written: string) => void): PinnedNetwork {
  return {
    async connect(ip) {
      const payload = new TextEncoder().encode(response);
      let offset = 0;
      let written = "";
      let tlsHost = "";
      const conn: Connection = {
        async read(buffer) {
          if (offset >= payload.length) return null;
          const count = Math.min(buffer.length, payload.length - offset);
          buffer.set(payload.subarray(offset, offset + count));
          offset += count;
          return count;
        },
        async write(buffer) {
          written += new TextDecoder().decode(buffer);
          return buffer.length;
        },
        close() {
          onClose?.(ip, tlsHost, written);
        },
      };
      (conn as Connection & { __setTlsHost: (h: string) => void }).__setTlsHost = (h) => { tlsHost = h; };
      return conn;
    },
    async startTls(conn, hostname) {
      (conn as Connection & { __setTlsHost?: (h: string) => void }).__setTlsHost?.(hostname);
      return conn;
    },
  };
}

test("validateAiProviderBaseUrl rejects unsafe provider URLs", () => {
  assert.equal(validateAiProviderBaseUrl("https://api.example.com/v1").hostname, "api.example.com");
  for (const url of [
    "http://api.example.com/v1",
    "https://127.0.0.1/v1",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/v1",
    "https://localhost/v1",
    "https://service.internal/v1",
    "https://user:pass@api.example.com/v1",
    "https://api.example.com:8443/v1",
  ]) {
    assert.throws(() => validateAiProviderBaseUrl(url), url);
  }
});

test("createPinnedAiFetch pins DNS, computes UTF-8 Content-Length, and does not follow redirects", async () => {
  const payload = JSON.stringify({ text: "你好世界" });
  const expectedBytes = new TextEncoder().encode(payload).byteLength;
  let captured = "";
  let capturedIp = "";
  let capturedHost = "";

  const pinnedFetch = createPinnedAiFetch({
    resolve: async () => ["93.184.216.34"],
    network: makeNetwork('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 9\r\n\r\n{"ok":12}', (ip, host, raw) => {
      capturedIp = ip;
      capturedHost = host;
      captured = raw;
    }),
  });

  const res = await pinnedFetch("https://api.example.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-key" },
    body: payload,
  });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '{"ok":12}');
  assert.equal(capturedIp, "93.184.216.34");
  assert.equal(capturedHost, "api.example.com");
  assert.match(captured, new RegExp(`Content-Length: ${expectedBytes}\\r\\n`, "i"));
  assert.match(captured, /^POST \/v1\/chat\/completions HTTP\/1\.1\r\nHost: api\.example\.com\r\n/);

  const redirectFetch = createPinnedAiFetch({
    resolve: async () => ["93.184.216.34"],
    network: makeNetwork("HTTP/1.1 302 Found\r\nLocation: https://127.0.0.1/secret\r\nContent-Length: 0\r\n\r\n"),
  });
  const redirectRes = await redirectFetch("https://api.example.com/v1/chat/completions", { method: "POST", body: "{}" });
  assert.equal(redirectRes.status, 302);
});

test("createPinnedAiFetch rejects private/mapped DNS before connecting and maps abort to AbortError", async () => {
  const blockedFetch = createPinnedAiFetch({
    resolve: async () => ["::ffff:a9fe:a9fe"],
    network: {
      connect: async () => assert.fail("Must not connect to metadata IP"),
      startTls: async (conn) => conn,
    },
  });
  await assert.rejects(
    blockedFetch("https://api.example.com/v1/chat/completions", { method: "POST", body: "{}" }),
    (error: unknown) => error instanceof AiGatewayError && !error.retryable,
  );

  const controller = new AbortController();
  controller.abort();
  const abortedFetch = createPinnedAiFetch({
    resolve: async () => ["93.184.216.34"],
    network: makeNetwork(""),
  });
  await assert.rejects(
    abortedFetch("https://api.example.com/v1/chat/completions", { method: "POST", body: "{}", signal: controller.signal }),
    (error: unknown) => error instanceof DOMException && error.name === "AbortError",
  );
});

test("createPinnedAiFetch decodes gzip JSON responses and fails over across validated IPs", async () => {
  const jsonText = '{"choices":[{"message":{"content":"ok"}}]}';
  const gz = new Uint8Array(await new Response(new Blob([jsonText]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const head = new TextEncoder().encode(`HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Encoding: gzip\r\nContent-Length: ${gz.byteLength}\r\n\r\n`);
  const payload = new Uint8Array(head.byteLength + gz.byteLength);
  payload.set(head, 0);
  payload.set(gz, head.byteLength);
  const tried: string[] = [];

  const pinnedFetch = createPinnedAiFetch({
    resolve: async () => ["93.184.216.34", "93.184.216.35"],
    network: {
      async connect(ip) {
        tried.push(ip);
        if (ip === "93.184.216.34") throw new Error("unreachable");
        let off = 0;
        return {
          async read(buf) {
            if (off >= payload.byteLength) return null;
            const n = Math.min(buf.byteLength, payload.byteLength - off);
            buf.set(payload.subarray(off, off + n));
            off += n;
            return n;
          },
          async write(buf) { return buf.byteLength; },
          close() {},
        };
      },
      async startTls(conn) { return conn; },
    },
  });

  const res = await pinnedFetch("https://api.example.com/v1/chat/completions", { method: "POST", body: "{}" });
  assert.deepEqual(tried, ["93.184.216.34", "93.184.216.35"]);
  assert.equal(res.headers.get("content-encoding"), null);
  assert.equal(await res.text(), jsonText);
});
