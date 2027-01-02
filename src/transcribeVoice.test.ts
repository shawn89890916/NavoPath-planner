import { afterEach, expect, it, vi } from "vitest";
import { transcribeVoice } from "./transcribeVoice";

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["https://connect.navopath.com/mcp", "https://navopath-mcp.shawn89890916.workers.dev/api/transcribe"],
  ["https://custom.example/mcp", "https://custom.example/api/transcribe"],
])("routes speech from %s to its transcription service", async (endpoint, expected) => {
  const fetcher = vi.fn(async () => Response.json({ text: " example " }));
  vi.stubGlobal("fetch", fetcher);
  const result = await transcribeVoice(endpoint, "test", { audioBase64: "AA==" });
  expect(fetcher).toHaveBeenCalledWith(expected, expect.objectContaining({ method: "POST" }));
  expect(result?.transcript).toBe("example");
});

it("allows the assistant fallback when direct transcription is unavailable", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
  expect(await transcribeVoice("https://custom.example/mcp", "test", {})).toBeUndefined();
});
