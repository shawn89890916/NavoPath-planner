// Explicit opt-in for preview builds. Retain manually configured legacy endpoints.
export function connectionGateway(preview?: string, project?: string, override?: string) {
  const enabled = preview === "true" && project === "https://qbfqiruwgyaxbzdyshdf.supabase.co" && !override;
  const origin = enabled ? "https://navopath-connect.shawn89890916.workers.dev" : "";
  return {
    connectOrigin: origin,
    mcpEndpoint: origin ? origin + "/mcp" : override || "https://navopath-mcp.shawn89890916.workers.dev/mcp",
    calendarEndpoint: origin || override || "https://navopath.com",
    calDavHost: origin ? new URL(origin).hostname : "navopath.com",
  };
}

export const { connectOrigin, mcpEndpoint, calendarEndpoint, calDavHost } = connectionGateway(
  import.meta.env.VITE_NAVOPATH_CONNECT, import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_MCP_ENDPOINT,
);
