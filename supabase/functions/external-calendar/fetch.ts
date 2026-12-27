import { connectAndRequestPinned, decodePinnedBody, type PinnedNetwork } from "../extension-download/pinned-http.ts";
import { resolvePublicCalendarHost, validateCalendarUrl } from "./security.ts";

export const MAX_CALENDAR_BYTES = 5 * 1024 * 1024;
export const MAX_CALENDAR_REDIRECTS = 3;
export const CALENDAR_FETCH_TIMEOUT_MS = 10_000;

export function safeCalendarError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/exceeds 5 MB|response too large/i.test(message)) return "Calendar feed exceeds 5 MB";
  if (/redirect limit/i.test(message)) return "Calendar redirect limit exceeded";
  if (/request failed \(\d{3}\)/i.test(message)) return message.match(/Calendar request failed \(\d{3}\)/i)?.[0] || "Calendar request failed";
  if (/encryption is not configured/i.test(message)) return "ICS encryption is not configured";
  if (/authentication required/i.test(message)) return "Authentication required";
  if (/malformed|invalid calendar|invalid ics|parse/i.test(message)) return "Calendar feed is invalid";
  if (/abort|timed? out|timeout/i.test(message)) return "Calendar request timed out";
  if (/https|port 443|private|loopback|link-local|public address|dns resolution|dns validation|credentials must not be embedded|local calendar hosts|ip-address calendar hosts|could not be resolved|invalid url/i.test(message)) {
    return "Calendar address is not permitted";
  }
  return "Calendar sync failed";
}

function defaultPinnedNetwork(): PinnedNetwork {
  return {
    connect: (hostname) => Deno.connect({ hostname, port: 443 }),
    startTls: (conn, hostname) => Deno.startTls(conn as Deno.TcpConn, { hostname }),
  };
}

function sanitizeHeaderValue(value: string | undefined): string | undefined {
  if (!value || /[\r\n]/.test(value)) return undefined;
  return value;
}

export async function fetchCalendar(
  rawUrl: string,
  conditional: { etag?: string; lastModified?: string } = {},
  deps?: {
    resolveDns?: (host: string, type: "A" | "AAAA") => Promise<string[]>;
    network?: PinnedNetwork;
    timeoutMs?: number;
  },
) {
  let url = validateCalendarUrl(rawUrl);
  const network = deps?.network ?? defaultPinnedNetwork();
  const timeoutMs = deps?.timeoutMs ?? CALENDAR_FETCH_TIMEOUT_MS;
  const encoder = new TextEncoder();
  const etag = sanitizeHeaderValue(conditional.etag);
  const lastModified = sanitizeHeaderValue(conditional.lastModified);

  for (let redirect = 0; redirect <= MAX_CALENDAR_REDIRECTS; redirect += 1) {
    const addresses = await resolvePublicCalendarHost(url, deps?.resolveDns);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let result: Awaited<ReturnType<typeof connectAndRequestPinned>> | undefined;
    try {
      const headers = [
        `GET ${url.pathname}${url.search} HTTP/1.1`,
        `Host: ${url.host}`,
        "Accept: text/calendar,text/plain;q=0.8",
        "Accept-Encoding: identity",
        "Connection: close",
      ];
      if (etag) headers.push(`If-None-Match: ${etag}`);
      if (lastModified) headers.push(`If-Modified-Since: ${lastModified}`);
      const requestBytes = encoder.encode([...headers, "", ""].join("\r\n"));
      result = await connectAndRequestPinned(url, addresses, controller.signal, network, {
        request: requestBytes,
        maxBodyBytes: MAX_CALENDAR_BYTES,
        statusOnly: false,
        allowCompressed: true,
      });

      const status = result.statusCode;
      if (status === 304) {
        return { notModified: true as const, etag: conditional.etag, lastModified: conditional.lastModified };
      }
      if (status >= 300 && status < 400) {
        const location = result.headers.location;
        if (!location || redirect === MAX_CALENDAR_REDIRECTS) throw new Error("Calendar redirect limit exceeded");
        url = validateCalendarUrl(new URL(location, url).toString());
        continue;
      }
      if (status < 200 || status >= 300) throw new Error(`Calendar request failed (${status})`);
      const declared = Number(result.headers["content-length"]);
      if (Number.isFinite(declared) && declared > MAX_CALENDAR_BYTES) throw new Error("Calendar feed exceeds 5 MB");

      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of result) {
        size += chunk.byteLength;
        if (size > MAX_CALENDAR_BYTES) throw new Error("Calendar feed exceeds 5 MB");
        chunks.push(new Uint8Array(chunk));
      }
      const rawBody = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { rawBody.set(chunk, offset); offset += chunk.length; }
      const body = await decodePinnedBody(rawBody, result.headers["content-encoding"], MAX_CALENDAR_BYTES);
      return {
        notModified: false as const,
        text: new TextDecoder().decode(body),
        etag: result.headers.etag || undefined,
        lastModified: result.headers["last-modified"] || undefined,
      };
    } catch (error) {
      if (error instanceof Error && /response too large/i.test(error.message)) {
        throw new Error("Calendar feed exceeds 5 MB");
      }
      if (controller.signal.aborted || (error instanceof Error && /abort|timed? out/i.test(error.message))) {
        throw new Error("Calendar request timed out");
      }
      throw error;
    } finally {
      result?.destroy();
      clearTimeout(timeout);
    }
  }
  throw new Error("Calendar redirect limit exceeded");
}
