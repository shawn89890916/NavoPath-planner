import assert from "node:assert/strict";
import test from "node:test";
import type { Connection, PinnedNetwork } from "../extension-download/pinned-http.ts";
import { fetchCalendar, MAX_CALENDAR_BYTES, safeCalendarError } from "./fetch.ts";
import { resolvePublicCalendarHost, validateCalendarUrl } from "./security.ts";

function makeNetwork(responses: string[], assertions?: (connectedIp: string, tlsHost: string, written: string) => void): {
  network: PinnedNetwork;
  written: string[];
  closedCount: () => number;
} {
  const written: string[] = [];
  let index = 0;
  let closed = 0;
  const network: PinnedNetwork = {
    async connect(ip) {
      const payload = new TextEncoder().encode(responses[index++] ?? "");
      let offset = 0;
      let request = "";
      let activeTlsHost = "";
      const conn: Connection = {
        async read(buffer) {
          if (offset >= payload.length) return null;
          const count = Math.min(buffer.length, payload.length - offset);
          buffer.set(payload.subarray(offset, offset + count));
          offset += count;
          return count;
        },
        async write(buffer) {
          const chunk = new TextDecoder().decode(buffer);
          request += chunk;
          written.push(chunk);
          return buffer.length;
        },
        close() {
          closed += 1;
          assertions?.(ip, activeTlsHost, request);
        },
      };
      (conn as Connection & { __setTlsHost: (h: string) => void }).__setTlsHost = (h) => { activeTlsHost = h; };
      return conn;
    },
    async startTls(conn, hostname) {
      (conn as Connection & { __setTlsHost?: (h: string) => void }).__setTlsHost?.(hostname);
      return conn;
    },
  };
  return { network, written, closedCount: () => closed };
}

test("fetchCalendar pins TCP to resolved IP while preserving TLS SNI and Host header", async () => {
  const exact = makeNetwork([
    "HTTP/1.1 200 OK\r\nETag: \"v1\"\r\nContent-Length: 15\r\n\r\nBEGIN:VCALENDAR",
  ], (ip, tlsHost, req) => {
    assert.equal(ip, "93.184.216.34");
    assert.equal(tlsHost, "calendar.example.com");
    assert.match(req, /^GET \/feed\.ics\?a=1 HTTP\/1\.1\r\nHost: calendar\.example\.com\r\n/);
    assert.match(req, /If-None-Match: "old"\r\n/);
    assert.doesNotMatch(req, /Injected-Header/i);
  });

  const result = await fetchCalendar(
    "https://calendar.example.com/feed.ics?a=1",
    { etag: "\"old\"", lastModified: "evil\r\nInjected-Header: 1" },
    {
      resolveDns: async (_host, type) => type === "A" ? ["93.184.216.34"] : [],
      network: exact.network,
    },
  );
  assert.equal(result.notModified, false);
  if (!result.notModified) {
    assert.equal(result.text, "BEGIN:VCALENDAR");
    assert.equal(result.etag, "\"v1\"");
  }
  assert.equal(exact.closedCount(), 1);
});

test("fetchCalendar blocks private DNS answers and unsafe redirects before connecting", async () => {
  await assert.rejects(
    fetchCalendar("https://calendar.example.com/feed.ics", {}, {
      resolveDns: async (_host, type) => type === "AAAA" ? ["::ffff:7f00:1"] : [],
      network: {
        connect: async () => assert.fail("Must not connect to private IP"),
        startTls: async (conn) => conn,
      },
    }),
    /Private and link-local/,
  );

  const redirectFixture = makeNetwork([
    "HTTP/1.1 302 Found\r\nLocation: https://127.0.0.1/secret.ics\r\nContent-Length: 0\r\n\r\n",
  ]);
  await assert.rejects(
    fetchCalendar("https://calendar.example.com/feed.ics", {}, {
      resolveDns: async (_host, type) => type === "A" ? ["93.184.216.34"] : [],
      network: redirectFixture.network,
    }),
    /IP-address calendar hosts/,
  );
});

test("fetchCalendar handles 304 not modified and enforces 5 MB limit", async () => {
  const notModifiedFixture = makeNetwork(["HTTP/1.1 304 Not Modified\r\nContent-Length: 0\r\n\r\n"]);
  const nm = await fetchCalendar("https://calendar.example.com/feed.ics", { etag: "\"v1\"" }, {
    resolveDns: async (_host, type) => type === "A" ? ["93.184.216.34"] : [],
    network: notModifiedFixture.network,
  });
  assert.deepEqual(nm, { notModified: true, etag: "\"v1\"", lastModified: undefined });

  const oversizedFixture = makeNetwork([
    `HTTP/1.1 200 OK\r\nContent-Length: ${MAX_CALENDAR_BYTES + 1}\r\n\r\n`,
  ]);
  await assert.rejects(
    fetchCalendar("https://calendar.example.com/feed.ics", {}, {
      resolveDns: async (_host, type) => type === "A" ? ["93.184.216.34"] : [],
      network: oversizedFixture.network,
    }),
    /exceeds 5 MB/,
  );
});

test("safeCalendarError maps all URL and DNS validation errors to permission denied message", async () => {
  const cases = [
    () => validateCalendarUrl("http://calendar.example.com/feed.ics"),
    () => validateCalendarUrl("https://user:pass@calendar.example.com/feed.ics"),
    () => validateCalendarUrl("https://localhost/feed.ics"),
    () => validateCalendarUrl("https://127.0.0.1/feed.ics"),
    () => validateCalendarUrl("not a url"),
  ];
  for (const run of cases) {
    try {
      run();
      assert.fail("Expected validation error");
    } catch (error) {
      assert.equal(safeCalendarError(error), "Calendar address is not permitted");
    }
  }
  await assert.rejects(
    resolvePublicCalendarHost(new URL("https://missing.example.com/feed.ics"), async () => []),
    (error) => safeCalendarError(error) === "Calendar address is not permitted",
  );
  assert.equal(safeCalendarError(new Error("Calendar feed exceeds 5 MB")), "Calendar feed exceeds 5 MB");
  assert.equal(safeCalendarError(new Error("Response too large")), "Calendar feed exceeds 5 MB");
});

test("fetchCalendar decodes gzip ICS feeds and fails over across validated IPs", async () => {
  const icsText = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR";
  const gz = new Uint8Array(await new Response(new Blob([icsText]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const head = new TextEncoder().encode(`HTTP/1.1 200 OK\r\nContent-Type: text/calendar\r\nContent-Encoding: gzip\r\nContent-Length: ${gz.byteLength}\r\n\r\n`);
  const payload = new Uint8Array(head.byteLength + gz.byteLength);
  payload.set(head, 0);
  payload.set(gz, head.byteLength);
  const tried: string[] = [];

  const result = await fetchCalendar("https://calendar.example.com/feed.ics", {}, {
    resolveDns: async (_host, type) => type === "A" ? ["93.184.216.34", "93.184.216.35"] : [],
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
  assert.deepEqual(tried, ["93.184.216.34", "93.184.216.35"]);
  assert.equal(result.notModified, false);
  if (!result.notModified) assert.equal(result.text, icsText);
});
