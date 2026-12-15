export function connectionGateway(project?: string, override?: string) {
  const origin = project === "https://qbfqiruwgyaxbzdyshdf.supabase.co" && !override ? "https://connect.navopath.com" : "";
  return {
    connectOrigin: origin,
    mcpEndpoint: origin ? origin + "/mcp" : override || "https://navopath-mcp.shawn89890916.workers.dev/mcp",
    calendarEndpoint: origin || override || "https://navopath.com",
    spCompanionUrl: origin
      ? "https://raw.githubusercontent.com/shawn89890916/NavoPath-planner/v2.2.1/integrations/super-productivity-navopath/navopath-sync-1.1.3.zip"
      : "https://github.com/shawn89890916/NavoPath-planner/raw/main/integrations/super-productivity-navopath/navopath-sync-1.1.2.zip",
    calDavHost: origin ? new URL(origin).hostname : "navopath.com",
  };
}
export let { mcpEndpoint, calendarEndpoint, calDavHost, spCompanionUrl } = connectionGateway(undefined, import.meta.env.VITE_MCP_ENDPOINT);
// Call from bootstrap only after resolving the active workspace backend.
export function configureConnectionGateway(project?: string) {
  ({ mcpEndpoint, calendarEndpoint, calDavHost, spCompanionUrl } = connectionGateway(project, import.meta.env.VITE_MCP_ENDPOINT));
}
