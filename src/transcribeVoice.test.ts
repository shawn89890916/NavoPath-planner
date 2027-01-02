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

it("appends workspace vocabulary hints to transcription prompt", async () => {
  let seenPrompt = "";
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    seenPrompt = JSON.parse(String(init?.body || "{}")).prompt || "";
    return Response.json({ text: "Mock3分析" });
  });
  await transcribeVoice("https://custom.example/mcp", "test", {
    audioBase64: "AA==",
    context: { language: "zh", vocabulary: ["Mock3分析", "TARA", "Mock3分析"] },
  });
  expect(seenPrompt).toContain("Mock3分析");
  expect(seenPrompt).toContain("TARA");
  expect(seenPrompt.indexOf("Mock3分析")).toBe(seenPrompt.lastIndexOf("Mock3分析"));
});
