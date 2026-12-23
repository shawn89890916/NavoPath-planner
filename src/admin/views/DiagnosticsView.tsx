import { useState } from "react";
import { Button, Input } from "../../components/UiPrimitives";
import { callAdminAction } from "../adminApi";
import { formatTime } from "../i18n";
import type { DiagnosticsSnapshot } from "../types";
import { Confirm, Copy, Grid, Pager, perPage, errorText, useQuery, type Props } from "./shared";

const failed = (status: string | null) => status === "error" || status === "failed";
function masked(value: string) {
  try { return "https://" + new URL(value).hostname + "/…"; }
  catch { return "—"; }
}
type Operation = { tokenId: string; name: string } | { eventId: string; name: string };

export default function DiagnosticsView({ t, session, revision }: Props) {
  const [filter, setFilter] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<Operation>();
  const [done, setDone] = useState(false);
  const readOnly = session.actor.role === "reviewer";
  const { data, failure, refresh } = useQuery<DiagnosticsSnapshot>("diagnostics.mcp_and_cloud",
    { userId: filter || undefined, page, perPage }, revision);
  const uid = (id: string) => <Copy text={id} t={t} />;
  const time = (date: string | null) => <time>{formatTime(date, t)}</time>;
  const status = (state: string | null) => <span className={failed(state) ? "warning" : ""}>{state || "—"}</span>;
  const heading = (label: string, count: number, badge = t.pageIssues, partial = false) => <h2 className="segment">{label}
    <small className={count ? "warning" : ""}>{badge} {count}{partial && <> · {t.diagnosticsPartial}</>}</small></h2>;
  const action = (op: Operation) => <Button disabled={readOnly} title={readOnly ? t.readOnly : undefined}
    onClick={() => { setConfirm(op); setDone(false); }}>{"tokenId" in op ? t.revokeNow : t.retry}</Button>;
  return <>
    <form className="bar" onSubmit={e => {
      e.preventDefault();
      const value = String(new FormData(e.currentTarget).get("uuid")).trim();
      const bad = !!value && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
      setInvalid(bad);
      if (bad) return;
      setPage(1); setFilter(value); setDone(false); refresh();
    }}>
      <Input name="uuid" type="search" placeholder={t.uuid} aria-label={t.uuid} aria-invalid={invalid} />
      <Button type="submit" variant="primary">{t.search}</Button>
    </form>
    {invalid && <p role="alert">{t.invalidUuid}</p>}
    {readOnly && <p>{t.readOnly}</p>}
    {done && <p role="status">{t.done}</p>}
    {failure ? <p role="alert">{errorText(failure, t)}</p> : !data ? <p>{t.loading}</p> : <>
      <Pager t={t} showCount={false} total={Math.max(...Object.values(data).map(section => section.total))} page={page} change={setPage} />
      {heading("MCP Tokens", data.tokens.rows.filter(r => r.revoked_at).length, t.revoked)}
      <Grid t={t} columns={[t.name, "UID", t.created, t.lastUsed, t.status, t.actions]} rows={data.tokens.rows.map(r => [
        <><b>{r.name}</b><small>{r.token_prefix}…</small></>, uid(r.user_id), time(r.created_at), time(r.last_used_at),
        r.revoked_at ? t.revoked : t.active, r.revoked_at ? "—" : action({ tokenId: r.id, name: r.name }),
      ])} />
      {heading(t.cloud, [...data.jobs.rows, ...data.events.rows, ...data.runs.rows].filter(r => failed(r.status)).length, t.pageIssues, Boolean(data.jobs.unavailable || data.events.unavailable))}
      <h3>{t.jobs}</h3>
      <Grid t={t} unavailable={data.jobs.unavailable} columns={["ID", "UID", t.trigger, t.status, t.time]} rows={data.jobs.rows.map(r =>
        [<code>{r.id}</code>, uid(r.user_id), r.trigger, status(r.status), time(r.started_at)])} />
      <h3>{t.workspaceEvents}</h3>
      <Grid t={t} unavailable={data.events.unavailable} columns={["ID", "UID", t.status, t.created, t.actions]} rows={data.events.rows.map(r =>
        [<code>{r.id}</code>, uid(r.user_id), status(r.status), time(r.created_at),
          r.status === "failed" ? action({ eventId: r.id, name: r.id }) : "—"])} />
      <h3>{t.runs}</h3>
      <Grid t={t} columns={["ID", "UID", t.trigger, t.status, t.created]} rows={data.runs.rows.map(r =>
        [<code>{r.id}</code>, uid(r.user_id), r.trigger, status(r.status), time(r.created_at)])} />
      {heading(t.sources, data.calendars.rows.filter(r => failed(r.sync_status)).length)}
      <Grid t={t} columns={[t.name, "UID", t.enabled, t.status, t.lastSync, t.nextSync]} rows={data.calendars.rows.map(r =>
        [<>{r.name}<small>{masked(r.display_url)}</small></>, uid(r.user_id), r.enabled ? t.enabled : t.disabled,
          status(r.sync_status), time(r.last_synced_at), time(r.next_sync_at)])} />
      {heading(t.sync, [...data.bridges.rows, ...data.spSync.rows].filter(r => failed(r.status)).length, t.pageIssues, Boolean(data.bridges.unavailable))}
      <h3>{t.bridge}</h3>
      <Grid t={t} unavailable={data.bridges.unavailable} columns={[t.device, "UID", t.status, t.success, t.seen]} rows={data.bridges.rows.map(r =>
        [<>{r.device_name}<small>{r.device_id}</small></>, uid(r.user_id), status(r.status), time(r.last_success_at), time(r.last_seen_at)])} />
      <h3>Super Productivity</h3>
      <Grid t={t} columns={["UID", t.status, "Revision", t.time]} rows={data.spSync.rows.map(r =>
        [uid(r.user_id), status(r.status), r.revision, time(r.updated_at)])} />
    </>}
    {confirm && !readOnly && <Confirm title={"tokenId" in confirm ? t.revokeNow : t.retry} t={t}
      close={() => setConfirm(undefined)} execute={async () => {
        if ("tokenId" in confirm) await callAdminAction("diagnostics.revoke_mcp_token", { tokenId: confirm.tokenId });
        else await callAdminAction("diagnostics.retry_workspace_event", { eventId: confirm.eventId });
        setConfirm(undefined); setDone(true); refresh();
      }}>
      <b>{confirm.name}</b><p>{"tokenId" in confirm ? t.revokeHint : t.retryHint}</p>
    </Confirm>}
  </>;
}
