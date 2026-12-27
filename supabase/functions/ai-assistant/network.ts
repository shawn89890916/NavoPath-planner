import { isForbiddenExtensionAddress, validateExtensionUrl } from "../extension-download/download.ts";
import { connectAndRequestPinned, decodePinnedBody, type PinnedNetwork } from "../extension-download/pinned-http.ts";
import { AiGatewayError } from "./gateway.ts";

const DEFAULT_MAX_BODY_BYTES = 8 * 1024 * 1024;
const BLOCKED_URL_MESSAGE = "Provider URL must be a public HTTPS address";

export function validateAiProviderBaseUrl(rawUrl: string): URL {
  return validateExtensionUrl(rawUrl);
}

function blockedError(detail = BLOCKED_URL_MESSAGE) {
  return new AiGatewayError("AI_PROVIDER", detail, false, [
    { provider: "custom", code: "AI_PROVIDER", elapsedMs: 0, detail },
  ]);
}

function defaultNetwork(): PinnedNetwork {
  return {
    connect: (hostname) => Deno.connect({ hostname, port: 443 }),
    startTls: (connection, hostname) => Deno.startTls(connection as Deno.TcpConn, { hostname }),
  };
}

async function defaultResolve(host: string): Promise<string[]> {
  const results = await Promise.allSettled([
    Deno.resolveDns(host, "A"),
    Deno.resolveDns(host, "AAAA"),
  ]);
  return results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
}

export function createPinnedAiFetch(deps?: {
  resolve?: (host: string) => Promise<string[]>;
  network?: PinnedNetwork;
  maxBodyBytes?: number;
}): typeof fetch {
  const resolve = deps?.resolve ?? defaultResolve;
  const network = deps?.network ?? defaultNetwork();
  const maxBodyBytes = deps?.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const encoder = new TextEncoder();

  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    let url: URL;
    try {
      url = validateAiProviderBaseUrl(rawUrl);
    } catch {
      throw blockedError();
    }

    const addresses = await resolve(url.hostname);
    if (!addresses.length || addresses.some(isForbiddenExtensionAddress)) {
      throw blockedError();
    }

    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!/^[A-Z]+$/.test(method)) throw blockedError("Invalid HTTP method");

    const sourceHeaders = new Headers(input instanceof Request ? input.headers : undefined);
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => sourceHeaders.set(key, value));
    }

    const headerLines = [
      `${method} ${url.pathname}${url.search} HTTP/1.1`,
      `Host: ${url.host}`,
      "Accept-Encoding: identity",
      "Connection: close",
    ];
    sourceHeaders.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (lower === "host" || lower === "content-length" || lower === "accept-encoding" || lower === "connection" || lower === "transfer-encoding") {
        return;
      }
      if (/[\r\n]/.test(key) || /[\r\n]/.test(value)) {
        throw blockedError("Invalid request header");
      }
      headerLines.push(`${key}: ${value}`);
    });

    let bodyBytes = new Uint8Array(0);
    if (init?.body != null) {
      if (typeof init.body === "string") {
        bodyBytes = encoder.encode(init.body);
      } else if (init.body instanceof Uint8Array) {
        bodyBytes = init.body;
      } else if (ArrayBuffer.isView(init.body)) {
        bodyBytes = new Uint8Array(init.body.buffer, init.body.byteOffset, init.body.byteLength);
      } else if (init.body instanceof ArrayBuffer) {
        bodyBytes = new Uint8Array(init.body);
      } else {
        throw blockedError("Unsupported request body");
      }
    }
    if (bodyBytes.byteLength > 0 || method === "POST" || method === "PUT" || method === "PATCH") {
      headerLines.push(`Content-Length: ${bodyBytes.byteLength}`);
    }

    const headBytes = encoder.encode([...headerLines, "", ""].join("\r\n"));
    const requestBytes = new Uint8Array(headBytes.byteLength + bodyBytes.byteLength);
    requestBytes.set(headBytes, 0);
    requestBytes.set(bodyBytes, headBytes.byteLength);

    const signal = init?.signal ?? new AbortController().signal;
    let res: Awaited<ReturnType<typeof connectAndRequestPinned>> | undefined;
    try {
      res = await connectAndRequestPinned(url, addresses, signal, network, {
        request: requestBytes,
        maxBodyBytes,
        statusOnly: false,
        allowCompressed: true,
      });
      const chunks: Uint8Array[] = [];
      let total = 0;
      for await (const chunk of res) {
        total += chunk.byteLength;
        if (total > maxBodyBytes) throw new Error("Response too large");
        chunks.push(new Uint8Array(chunk));
      }
      const rawBody = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        rawBody.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const encoding = res.headers["content-encoding"]?.trim().toLowerCase();
      const responseBody = await decodePinnedBody(rawBody, encoding, maxBodyBytes);
      const responseHeaders = encoding && encoding !== "identity"
        ? (() => {
            const copy = { ...res.headers };
            delete copy["content-encoding"];
            delete copy["content-length"];
            return copy;
          })()
        : res.headers;
      const nullBodyStatus = res.statusCode === 204 || res.statusCode === 205 || res.statusCode === 304;
      return new Response(nullBodyStatus ? null : responseBody, {
        status: res.statusCode,
        headers: responseHeaders,
      });
    } catch (error) {
      if (signal.aborted) {
        throw new DOMException("aborted", "AbortError");
      }
      throw error;
    } finally {
      res?.destroy();
    }
  };
}
