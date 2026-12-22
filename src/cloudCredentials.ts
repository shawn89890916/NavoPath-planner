import type { SupabaseClient } from "@supabase/supabase-js";
import type { McpTokenMetadata, CalendarFeedTokenMetadata } from "./types";
function tokenMetadata(row: any): McpTokenMetadata {
  return { id: row.id, name: row.name, tokenPrefix: row.token_prefix, createdAt: row.created_at, lastUsedAt: row.last_used_at || undefined };
}

function calendarTokenMetadata(row: any): CalendarFeedTokenMetadata {
  return { id: row.id, tokenPrefix: row.token_prefix, createdAt: row.created_at, lastUsedAt: row.last_used_at || undefined };
}

export function cloudCredentials(supabase: SupabaseClient, requireUser: () => Promise<unknown>,
  retryTransientRequest: (call: () => any, options?: {retryAuthRejection?:boolean}) => Promise<any>,
  sha256: (input:string)=>Promise<string>) {
  return {
    listMcpTokens: async () => {
      await requireUser();
      const { data, error } = await retryTransientRequest(() => supabase.rpc("list_mcp_tokens"), { retryAuthRejection: true });
      if (error) throw new Error(error.message);
      return (data || []).map(tokenMetadata);
    },
    createMcpToken: async (name:string) => {
      await requireUser();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = `nvp_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
      const tokenDigest = await sha256(token);
      const { data, error } = await retryTransientRequest(() => supabase.rpc("create_mcp_token", {
        token_name: name.trim() || "MCP client",
        token_digest: tokenDigest,
        token_label_prefix: token.slice(0, 12),
      }), { retryAuthRejection: true });
      if (error) throw new Error(error.message);
      if (!data?.[0]?.id) {
        throw new Error("The server did not confirm saving this token. Please try again.");
      }
      return { token, metadata: tokenMetadata(data?.[0]) };
    },
    revokeMcpToken: async (id:string) => {
      await requireUser();
      const { error } = await retryTransientRequest(() => supabase.rpc("revoke_mcp_token", { token_id: id }), { retryAuthRejection: true });
      if (error) throw new Error(error.message);
    },
    getCalDavCredential: async () => {
      await requireUser();
      const { data, error } = await retryTransientRequest(() => supabase.rpc("get_caldav_credential"));
      if (error) throw new Error(error.message);
      return data?.[0] || null;
    },
    createCalDavCredential: async () => {
      await requireUser();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const password = "nvd_" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
      const digest = await sha256(password);
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const { data, error } = await retryTransientRequest(() => supabase.rpc("create_caldav_credential", {
        password_digest: digest,
        connection_timezone: timezone,
      }));
      if (error) throw new Error(error.message);
      if (!data?.[0]?.username) throw new Error("The server did not confirm the calendar password.");
      return { ...data[0], password };
    },
    revokeCalDavCredential: async () => {
      await requireUser();
      const { error } = await retryTransientRequest(() => supabase.rpc("revoke_caldav_credential"));
      if (error) throw new Error(error.message);
    },
    listCalendarFeedTokens: async () => {
      await requireUser();
      const { data, error } = await retryTransientRequest(() => supabase.rpc("list_calendar_feed_tokens"));
      if (error) throw new Error(error.message);
      return (data || []).map(calendarTokenMetadata);
    },
    createCalendarFeedToken: async () => {
      await requireUser();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = `nvc_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
      const tokenDigest = await sha256(token);
      const { data, error } = await retryTransientRequest(() => supabase.rpc("create_calendar_feed_token", {
        token_digest: tokenDigest,
        token_label_prefix: token.slice(0, 12),
      }));
      if (error) throw new Error(error.message);
      return { token, metadata: calendarTokenMetadata(data?.[0]) };
    },
    revokeCalendarFeedToken: async (id:string) => {
      await requireUser();
      const { error } = await retryTransientRequest(() => supabase.rpc("revoke_calendar_feed_token", { token_id: id }));
      if (error) throw new Error(error.message);
    },
  };
}
