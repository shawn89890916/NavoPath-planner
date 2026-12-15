import { expect, it } from "vitest";
import { connectionGateway } from "./connectionGateway";

it("requires an explicit new-project preview and preserves custom gateway overrides", () => {
  const project = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
  const preview = "https://navopath-connect.shawn89890916.workers.dev";
  const custom = "https://custom.example/mcp";
  const legacy = {
    connectOrigin: "", mcpEndpoint: "https://navopath-mcp.shawn89890916.workers.dev/mcp",
    calendarEndpoint: "https://navopath.com", calDavHost: "navopath.com",
  };
  expect(connectionGateway()).toEqual(legacy);
  expect(connectionGateway(undefined, project)).toEqual(legacy);
  expect(connectionGateway("true", "https://other.example")).toEqual(legacy);
  expect(connectionGateway("true", project, custom)).toEqual({ ...legacy, mcpEndpoint: custom, calendarEndpoint: custom });
  expect(connectionGateway("true", project)).toEqual({
    connectOrigin: preview, mcpEndpoint: preview + "/mcp", calendarEndpoint: preview, calDavHost: new URL(preview).hostname,
  });
});
