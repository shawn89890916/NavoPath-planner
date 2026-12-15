import { createClient } from "@supabase/supabase-js";
import type { Messages } from "./i18n";

const env = import.meta.env;
const supabaseUrl = (env.VITE_ADMIN_SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const anonKey = env.VITE_ADMIN_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
export const isConfigured = Boolean(supabaseUrl && anonKey && URL.canParse(supabaseUrl));
const client = isConfigured ? createClient(supabaseUrl, anonKey, {
  auth: { storageKey: "navopath-admin-auth", persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
}) : null;

export class AdminApiError extends Error {
  status: number;
  action?: string;
  constructor(status: number, action?: string) { super("Admin request failed"); this.status = status; this.action = action; }
}
export function errorText(error: unknown, t: Messages) {
  const status = error instanceof AdminApiError ? error.status : 0;
  if (error instanceof AdminApiError && error.status === 403 && error.action && error.action !== "session.me") return t.forbidden;
  return status === 401 ? t.expired : status === 403 ? t.denied : status === 409 ? t.conflict :
    status === 400 ? t.bad : status === 0 ? t.network : status === 422 ? t.invalid : t.failed;
}
export async function signInWithPassword(email: string, password: string) {
  if (!client) throw new AdminApiError(503);
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new AdminApiError(error.status === 400 ? 422 : error.status ?? 0);
}
export async function signOut() {
  const result = await client?.auth.signOut({ scope: "local" });
  if (result?.error) throw new AdminApiError(result.error.status ?? 0);
}
export async function getSession() {
  return (await client?.auth.getSession())?.data.session ?? null;
}
export function onAuthStateChange(listener: (token: string | null) => void) {
  const sub = client?.auth.onAuthStateChange((_event, session) => listener(session?.access_token ?? null));
  return () => sub?.data.subscription.unsubscribe();
}
type DenialListener = (token: string, error: AdminApiError) => void;
const denials = new Set<DenialListener>();
export function onAccessDenied(listener: DenialListener) {
  denials.add(listener);
  return () => { denials.delete(listener); };
}
export async function callAdminAction<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const token = (await getSession())?.access_token;
  if (!token) throw new AdminApiError(401);
  const response = await fetch(`${supabaseUrl}/functions/v1/admin-console`, {
    method: "POST", cache: "no-store", redirect: "error",
    headers: { Authorization: `Bearer ${token}`, apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, action }),
  });
  if (!response.ok) {
    const error = new AdminApiError(response.status, action);
    if (response.status === 401 || (response.status === 403 && action === "session.me")) {
      denials.forEach(listener => listener(token, error));
    }
    throw error;
  }
  return response.json();
}
