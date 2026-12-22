import {ResourceMonitor} from "./ResourceMonitor";
import { useEffect, useState } from "react";
import { Button, Divider } from "../../components/UiPrimitives";
import { UiChevronRightIcon } from "../../components/UiIcons";
import { callAdminAction, errorText } from "../adminApi";
import { formatTime, type Messages } from "../i18n";
import type { AdminTab, AuditLogRow, OverviewSummary, Page } from "../types";

const actions: Record<string, keyof Messages> = {
  "users.set_ai_quota_override": "adjust", "users.reset_ai_usage": "reset", "extensions.create_submission": "create",
  "extensions.review_submission": "review", "diagnostics.revoke_mcp_token": "revoke",
  "diagnostics.retry_workspace_event": "requeue", "ops.upsert_config": "update",
};
export function OverviewView({ monitor, t, revision, navigate }: {
  monitor?:boolean; t: Messages; revision: number; navigate: (tab: AdminTab) => void;
}) {
  const [result, setResult] = useState<[OverviewSummary, Page<AuditLogRow>]>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    let live = true;
    setError(undefined);
    setResult(undefined);
    Promise.all([callAdminAction<OverviewSummary>("overview.summary"),
      callAdminAction<Page<AuditLogRow>>("ops.list_audit_logs", { perPage: 8 })])
      .then(value => { if (live) setResult(value); }).catch(e => { if (live) setError(e); });
    return () => { live = false; };
  }, [revision]);
  if (error) return <p role="alert">{errorText(error, t)}</p>;
  if (!result) return <p role="status">{t.loading}</p>;
  const [s, logs] = result;
  const issues = s.failedEvents + s.errorCalendars + s.errorBridges;
  const metrics: [string, number, AdminTab, string?][] = [
    [t.accounts, s.users, "users"], [t.chats, s.weeklyAiChats, "users", t.weekly + " " + s.weeklyLimit],
    [t.overrides, s.activeOverrides, "users"], [t.tokens, s.activeMcpTokens, "diagnostics"],
    [t.pending, s.pendingSubmissions, "extensions"], [t.issues, issues, "diagnostics",
      [t.events + " " + s.failedEvents, t.calendars + " " + s.errorCalendars, t.bridges + " " + s.errorBridges].join(" · ")],
  ];
  return <>
    <p className="week">{t.week} <time>{s.weekStart}</time> · {t.zone}</p>
    <div className="metrics">{metrics.map(([label, value, destination, note]) =>
      <Button variant="ghost" key={label} onClick={() => navigate(destination)}>
        <span>{label} <UiChevronRightIcon size={14} /></span>
        <strong className={label === t.issues && issues ? "warning" : ""}>{value.toLocaleString()}</strong>
        {note && <small>{note}</small>}
      </Button>)}</div>
    {monitor && <ResourceMonitor t={t} revision={revision}/>}
    <h2>{t.recent}</h2>
    <Divider />
    {logs.rows.length === 0 && <p>{t.empty}</p>}
    <ol className="audit">{logs.rows.map(row => <li key={row.id}>
      <time>{formatTime(row.created_at, t)}</time><b>{t[actions[row.action]] ?? row.action}</b>
      <span>{row.actor_email || row.actor_user_id || "—"}</span><code>{row.target_id}</code>
    </li>)}</ol>
  </>;
}
