export type AdminTab = "overview" | "users" | "extensions" | "diagnostics" | "operations" | "devtools";
export type AdminActor = { userId: string; email: string; role: "owner" | "admin" | "reviewer"; source: "db" | "env" };
type Week = { weekStart: string; resetAt: string };
export type AdminSession = { actor: AdminActor; env: Week & { mcpEndpoint: string; defaultLimit: number } };
export type OverviewSummary = Week & {
  users: number; weeklyAiChats: number; weeklyLimit: number; activeOverrides: number; activeMcpTokens: number;
  pendingSubmissions: number; failedEvents: number; errorCalendars: number; errorBridges: number;
};
export type AdminUserRow = {
  user_id: string; email: string | null; created_at: string | null; last_sign_in_at: string | null;
  used: number; effective_limit: number; weekly_limit: number | null; expires_at: string | null; reason: string | null;
};
export type UserPage = Week & { users: AdminUserRow[]; page: number; perPage: number; total: number };
type Json = Record<string, unknown>;
export type ExtensionSubmission = {
  id: string; extension_id: string; kind: "plugin" | "theme"; name: string; version: string; api_version: 1 | 2;
  author: string; submitter_user_id: string | null; package_url: string; sha256: string; manifest: Json;
  validation_report: Json; status: "pending" | "approved" | "rejected" | "published" | "archived";
  review_note: string; reviewed_by: string | null; reviewed_at: string | null; created_at: string; updated_at: string;
};
export type Page<T> = { rows: T[]; total: number; unavailable?: true; reason?: "missing_table" };
type Identified = { id: string; user_id: string };
type EventRow = Identified & { status: string; created_at: string };
export type DiagnosticsSnapshot = {
  tokens: Page<Identified & { name: string; token_prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null }>;
  jobs: Page<Identified & { trigger: string; status: string; model_called: boolean; started_at: string; finished_at: string | null }>;
  events: Page<EventRow & { processing_started_at: string | null; processed_at: string | null }>;
  runs: Page<EventRow & { trigger: string; updated_at: string }>;
  calendars: Page<Identified & { name: string; display_url: string; enabled: boolean; sync_status: string;
    last_synced_at: string | null; next_sync_at: string | null; updated_at: string }>;
  bridges: Page<{ user_id: string; device_id: string; device_name: string; status: string; last_success_at: string | null; last_seen_at: string }>;
  spSync: Page<{ user_id: string; status: string | null; revision: number; updated_at: string }>;
};
export type PlatformConfigRow = {
  key: string; category: "feature_flag" | "announcement" | "release" | "ai_quota";
  value: Json; description: string; updated_by: string | null; updated_at: string;
};
export type AuditLogRow = {
  id: string; actor_user_id: string | null; actor_email: string; action: string;
  target_type: string; target_id: string; payload: Json; created_at: string;
};
export type McpProbeResult = {
  status: number; ok: boolean; latencyMs: number; resource?: string; authorizationServers?: string[];
  protocolVersion?: string; serverInfo?: { name: string; version: string }; toolCount?: number; toolNames?: string[];
};
