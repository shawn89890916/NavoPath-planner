export type AdminActor = {
  userId: string;
  email: string;
  role: "owner" | "admin" | "reviewer";
  source: "db" | "env";
};

export function parseAllowedOrigins(raw?: string) {
  return (raw?.trim() || "https://admin.navopath.com").split(",").map(s => s.trim())
    .filter(origin => /^https?:\/\/[^/?#@*\s]+$/.test(origin));
}

export function buildCorsHeaders(origin: string | null, allowedOrigins: string[], allowLocal = true) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
  const local = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i;
  if (origin && !origin.includes("*") && (local.test(origin) ? allowLocal : allowedOrigins.includes(origin))) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

export function resolveAdminActor(
  user: { id: string; email?: string; email_confirmed_at?: string | null },
  adminRow: { user_id?: string; role: string } | null,
  allowlistEmailsRaw = "",
): AdminActor | null {
  const email = user.email?.trim().toLowerCase() || "";
  if (adminRow) {
    if (adminRow.user_id !== undefined && adminRow.user_id !== user.id) return null;
    const role = adminRow.role;
    if (role !== "owner" && role !== "admin" && role !== "reviewer") return null;
    return { userId: user.id, email, role, source: "db" };
  }
  if (email && user.email_confirmed_at && allowlistEmailsRaw.toLowerCase().split(",").some(s => s.trim() === email)) {
    return { userId: user.id, email, role: "owner", source: "env" };
  }
  return null;
}
