import assert from "node:assert/strict";
import test from "node:test";
import { connectAndRequestPinned, decodePinnedBody, pinnedHttpRequest, type Connection } from "./pinned-http.ts";

function fixture(response: string, fragment = 7) {
  const bytes = new TextEncoder().encode(response);
  let offset = 0, closed = 0, written = "";
  const connection: Connection = {
    async read(buffer) {
      if (offset === bytes.length) return null;
      const count = Math.min(fragment, buffer.length, bytes.length - offset);
      buffer.set(bytes.subarray(offset, offset + count)); offset += count; return count;
    },
    async write(buffer) { written += new TextDecoder().decode(buffer); return buffer.length; },
    close() { closed++; },
  };
  return { connection, closed: () => closed, written: () => written, network: {
    async connect(ip: string) { assert.equal(ip, "8.8.8.8"); return connection; },
    async startTls(conn: Connection, hostname: string) { assert.equal(conn, connection); assert.equal(hostname, "example.com"); return connection; },
  } };
}
async function body(response: AsyncIterable<Uint8Array>) {
  const chunks = [];
  for await (const chunk of response) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString();
}
test("native Edge transport pins TCP while preserving TLS identity and HTTP Host", async () => {
  const f = fixture("HTTP/1.1 200 OK\r\nContent-Length: 7\r\n\r\npackage");
  const result = await pinnedHttpRequest(new URL("https://example.com/package?q=1"), "8.8.8.8", new AbortController().signal, f.network);
  assert.equal(result.statusCode, 200); assert.equal(await body(result), "package");
  assert.match(f.written(), /^GET \/package\?q=1 HTTP\/1.1\r\nHost: example.com\r\n/);
  assert.doesNotMatch(f.written(), /Authorization|Cookie/i); assert.equal(f.closed(), 1);
});
test("native Edge transport reads fragmented chunks and interim responses", async () => {
  const f = fixture("HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3;extension=yes\r\npac\r\n4\r\nkage\r\n0\r\n\r\n", 1);
  const result = await pinnedHttpRequest(new URL("https://example.com/x"), "8.8.8.8", new AbortController().signal, f.network);
  assert.equal(await body(result), "package"); assert.equal(f.closed(), 1);
});
test("native Edge transport rejects ambiguous framing, oversized headers and truncation", async () => {
  for (const wire of [
    "HTTP/1.1 200 OK\r\nContent-Length: 7\r\nContent-Length: 8\r\n\r\npackage",
    "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Length: 0\r\n\r\n",
    "HTTP/1.1 200 OK\r\nContent-Length: 8\r\n\r\npackage",
    "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2000000\r\n",
    "HTTP/1.1 200 OK\r\nX-Long: " + "x".repeat(8200),
  ]) {
    const f = fixture(wire, 16384);
    await assert.rejects(async () => body(await pinnedHttpRequest(new URL("https://example.com/x"), "8.8.8.8", new AbortController().signal, f.network)));
    assert.equal(f.closed(), 1);
  }
});
test("native Edge transport aborts a pending TCP connection and closes it if it arrives late", async () => {
  const controller = new AbortController();
  let finish!: (connection: Connection) => void;
  const f = fixture("");
  const pending = pinnedHttpRequest(new URL("https://example.com/x"), "8.8.8.8", controller.signal, { ...f.network, connect: () => new Promise(resolve => { finish = resolve; }) });
  controller.abort(); await assert.rejects(pending, /timed out/);
  finish(f.connection); await Promise.resolve(); assert.equal(f.closed(), 1);
});

async function compressBytes(text: string, format: CompressionFormat): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

test("allowCompressed accepts gzip and deflate responses and enforces decompressed size cap", async () => {
  const gz = await compressBytes("hello compressed world", "gzip");
  assert.equal(new TextDecoder().decode(await decodePinnedBody(gz, "gzip", 1024)), "hello compressed world");
  const df = await compressBytes("hello deflate world", "deflate");
  assert.equal(new TextDecoder().decode(await decodePinnedBody(df, "deflate", 1024)), "hello deflate world");
  assert.equal(new TextDecoder().decode(await decodePinnedBody(new TextEncoder().encode("plain"), "identity", 1024)), "plain");

  const bomb = await compressBytes("A".repeat(2048), "gzip");
  await assert.rejects(() => decodePinnedBody(bomb, "gzip", 128), /Response too large/);
  await assert.rejects(() => decodePinnedBody(gz, "br", 1024), /Unsupported content encoding/);

  const wire = new TextEncoder().encode(`HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: ${gz.byteLength}\r\n\r\n`);
  const full = new Uint8Array(wire.byteLength + gz.byteLength);
  full.set(wire, 0);
  full.set(gz, wire.byteLength);
  const mkNet = () => {
    let off = 0;
    const conn: Connection = {
      async read(buf) {
        if (off >= full.byteLength) return null;
        const n = Math.min(buf.byteLength, full.byteLength - off);
        buf.set(full.subarray(off, off + n));
        off += n;
        return n;
      },
      async write(buf) { return buf.byteLength; },
      close() {},
    };
    return { connect: async () => conn, startTls: async (c: Connection) => c };
  };
  await assert.rejects(
    pinnedHttpRequest(new URL("https://example.com/x"), "8.8.8.8", new AbortController().signal, mkNet()),
    /Compressed extension downloads are unsupported/,
  );
  const allowed = await pinnedHttpRequest(
    new URL("https://example.com/x"),
    "8.8.8.8",
    new AbortController().signal,
    mkNet(),
    { request: new TextEncoder().encode("GET /x HTTP/1.1\r\nHost: example.com\r\n\r\n"), maxBodyBytes: 1024, statusOnly: false, allowCompressed: true },
  );
  const chunks: Uint8Array[] = [];
  for await (const c of allowed) chunks.push(new Uint8Array(c));
  const raw = new Uint8Array(chunks.reduce((s, c) => s + c.byteLength, 0));
  let o = 0;
  for (const c of chunks) { raw.set(c, o); o += c.byteLength; }
  assert.equal(new TextDecoder().decode(await decodePinnedBody(raw, allowed.headers["content-encoding"], 1024)), "hello compressed world");
});

test("connectAndRequestPinned fails over before writing but never retries after bytes are written", async () => {
  const attempted: string[] = [];
  const f = fixture("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok");
  const res = await connectAndRequestPinned(
    new URL("https://example.com/x"),
    ["1.1.1.1", "8.8.8.8"],
    new AbortController().signal,
    {
      async connect(ip) {
        attempted.push(ip);
        if (ip === "1.1.1.1") throw new Error("connect ECONNREFUSED");
        return f.connection;
      },
      async startTls(c) { return c; },
    },
    { request: new TextEncoder().encode("POST /x HTTP/1.1\r\nHost: example.com\r\n\r\n"), maxBodyBytes: 1024, statusOnly: false },
  );
  assert.deepEqual(attempted, ["1.1.1.1", "8.8.8.8"]);
  assert.equal(await body(res), "ok");

  const attemptedAfterWrite: string[] = [];
  await assert.rejects(
    connectAndRequestPinned(
      new URL("https://example.com/x"),
      ["1.1.1.1", "8.8.8.8"],
      new AbortController().signal,
      {
        async connect(ip) {
          attemptedAfterWrite.push(ip);
          return {
            read: async () => { throw new Error("reset after write"); },
            write: async (buf) => buf.byteLength,
            close() {},
          };
        },
        async startTls(c) { return c; },
      },
      { request: new TextEncoder().encode("POST /x HTTP/1.1\r\nHost: example.com\r\n\r\n"), maxBodyBytes: 1024, statusOnly: false },
    ),
    /reset after write/,
  );
  assert.deepEqual(attemptedAfterWrite, ["1.1.1.1"]);
});

test("pinned-http handles empty compressed bodies, duplicate Content-Encoding, and unframed overflow", async () => {
  const empty = await decodePinnedBody(new Uint8Array(0), "gzip", 1024);
  assert.equal(empty.byteLength, 0);

  const dup = fixture("HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Encoding: deflate\r\nContent-Length: 0\r\n\r\n", 16384);
  await assert.rejects(
    pinnedHttpRequest(new URL("https://example.com/x"), "8.8.8.8", new AbortController().signal, dup.network, {
      request: new TextEncoder().encode("GET /x HTTP/1.1\r\nHost: example.com\r\n\r\n"),
      maxBodyBytes: 1024,
      statusOnly: false,
      allowCompressed: true,
    }),
    /Ambiguous extension HTTP headers/,
  );

  const exact = fixture(`HTTP/1.1 200 OK\r\n\r\n${"a".repeat(16)}`, 16384);
  const exactRes = await pinnedHttpRequest(new URL("https://example.com/x"), "8.8.8.8", new AbortController().signal, exact.network, {
    request: new TextEncoder().encode("GET /x HTTP/1.1\r\nHost: example.com\r\n\r\n"),
    maxBodyBytes: 16,
    statusOnly: false,
  });
  assert.equal(await body(exactRes), "a".repeat(16));

  const overflow = fixture(`HTTP/1.1 200 OK\r\n\r\n${"a".repeat(17)}`, 16384);
  const overflowRes = await pinnedHttpRequest(new URL("https://example.com/x"), "8.8.8.8", new AbortController().signal, overflow.network, {
    request: new TextEncoder().encode("GET /x HTTP/1.1\r\nHost: example.com\r\n\r\n"),
    maxBodyBytes: 16,
    statusOnly: false,
  });
  await assert.rejects(() => body(overflowRes), /Response too large/);
});
