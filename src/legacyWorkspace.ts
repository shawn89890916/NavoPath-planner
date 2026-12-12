import type { PlannerData, Settings } from "./types";
import { normalizeSettings } from "./defaultSettings";

export type WorkspaceCopy = { data: PlannerData; settings: Settings };

export function storedWorkspaceAccount(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const session = JSON.parse(raw);
    if (typeof session.access_token !== "string" || !session.access_token
      || typeof session.refresh_token !== "string" || !session.refresh_token) return null;
    const id = session.user?.id;
    return typeof id === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function isWorkspaceOutage(error: unknown): boolean {
  const message = typeof error === "string" ? error : String((error as { message?: string } | null)?.message || "");
  const status = Number((error as { status?: number } | null)?.status);
  // An invalid session, permission failure, or different signed-in account is not an outage.
  if ([400, 401, 403, 404, 422].includes(status)) return false;
  return [0, 402, 408, 425, 429, 500, 502, 503, 504].includes(status)
    || /exceed_egress_quota|(?:^|\b)402(?:\b|$)|(?:service|project).*(?:temporarily|unavailable|restricted)|failed to fetch|fetch failed|network ?error|network request failed|load failed|time(?:d )?out|aborterror|bad gateway/i.test(message);
}

export function scopedWorkspaceSnapshot(
  accountId: string,
  snapshot: { authUser?: { id?: string } | null; data?: PlannerData | null; settings?: Partial<Settings> | null } | null,
): WorkspaceCopy | null {
  if (snapshot?.authUser?.id !== accountId || !snapshot.settings
    || !Array.isArray(snapshot.data?.tasks) || !Array.isArray(snapshot.data?.projects)) return null;
  return { data: snapshot.data, settings: normalizeSettings(snapshot.settings) };
}
