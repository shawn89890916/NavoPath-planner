import { expect, it } from "vitest";
import { connectionGateway } from "./connectionGateway";
it("selects the new gateway only for the exact selected cloud and preserves overrides", () => {
  const project = "https://qbfqiruwgyaxbzdyshdf.supabase.co";
  expect(connectionGateway().mcpEndpoint).toBe("https://navopath-mcp.shawn89890916.workers.dev/mcp");
  expect(connectionGateway("https://qplymrkgsnaaamxggwxw.supabase.co")).toEqual(connectionGateway());
  expect(connectionGateway(project + ".example")).toEqual(connectionGateway());
  expect(connectionGateway(project, "https://custom.example/mcp").mcpEndpoint).toBe("https://custom.example/mcp");
  expect(connectionGateway(project).mcpEndpoint).toBe("https://connect.navopath.com/mcp");
  expect(connectionGateway(project).spCompanionUrl).toContain("/v2.2.1/integrations/super-productivity-navopath/navopath-sync-1.1.3.zip");
  expect(connectionGateway().spCompanionUrl).toContain("/raw/main/integrations/super-productivity-navopath/navopath-sync-1.1.2.zip");
  expect(connectionGateway(project).calDavHost).toBe("connect.navopath.com");
});
