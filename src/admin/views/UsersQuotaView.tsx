import { useEffect, useState } from "react";
import { Button, IconButton, Input, Modal } from "../../components/UiPrimitives";
import { UiCopyIcon, UiSearchIcon } from "../../components/UiIcons";
import { callAdminAction, errorText } from "../adminApi";
import { formatTime, type Messages } from "../i18n";
import type { AdminActor, AdminUserRow, UserPage } from "../types";

type Edit = { user: AdminUserRow; reset: boolean };
function localTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function QuotaDialog({ edit, t, close, saved }: {
  edit: Edit; t: Messages; close: () => void; saved: () => void;
}) {
  const { user, reset } = edit;
  const title = reset ? t.reset : t.adjust;
  const [limit, setLimit] = useState(String(user.weekly_limit ?? user.effective_limit));
  const [expiry, setExpiry] = useState(localTime(user.expires_at));
  const [reason, setReason] = useState(user.reason ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function submit(clear = false) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const userId = user.user_id;
      if (reset) await callAdminAction("users.reset_ai_usage", { userId });
      else await callAdminAction("users.set_ai_quota_override", {
        userId, weeklyLimit: clear ? null : Number(limit), reason: clear ? "" : reason,
        expiresAt: clear || !expiry ? null : new Date(expiry).toISOString(),
      });
      saved();
    } catch (e) { setError(e); setBusy(false); }
  }
  return <Modal label={title} role={reset ? "alertdialog" : "dialog"} onClose={busy ? undefined : close}
    onKeyDown={e => { if (e.key === "Escape" && !busy) close(); }}>
    <h2>{title}</h2>
    <p>{user.email || user.user_id}</p>
    <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      {reset ? <p>{t.confirmHint}</p> : <>
        <label>{t.limit}<Input type="number" required min={0} max={10000} step={1}
          value={limit} onChange={e => setLimit(e.target.value)} /></label>
        <label>{t.expires}<Input type="datetime-local" value={expiry} onChange={e => setExpiry(e.target.value)} /></label>
        <label>{t.reason}<textarea maxLength={500} rows={3} value={reason} onChange={e => setReason(e.target.value)} /></label>
        {user.weekly_limit !== null && <Button variant="text" disabled={busy} onClick={() => submit(true)}>{t.clear}</Button>}
      </>}
      {!!error && <p role="alert">{errorText(error, t)}</p>}
      <div className="actions">
        <Button disabled={busy} onClick={close}>{t.cancel}</Button>
        <Button type="submit" variant={reset ? "danger" : "primary"} pending={busy}>
          {busy ? t.loading : reset ? t.confirmReset : t.save}
        </Button>
      </div>
    </form>
  </Modal>;
}

export function UsersQuotaView({ t, actor, revision }: { t: Messages; actor: AdminActor; revision: number }) {
  const readOnly = actor.role === "reviewer";
  const [query, setQuery] = useState({ search: "", page: 1, perPage: 20 });
  const [result, setResult] = useState<UserPage>();
  const [error, setError] = useState<unknown>();
  const [edit, setEdit] = useState<Edit>();
  const [notice, setNotice] = useState<keyof Messages>();
  useEffect(() => {
    let live = true;
    setError(undefined);
    setResult(undefined);
    callAdminAction<UserPage>("users.list", query).then(data => {
      if (!live) return;
      if (!data.users.length && query.page > 1) setQuery({ ...query, page: 1 });
      else setResult(data);
    }).catch(e => { if (live) setError(e); });
    return () => { live = false; };
  }, [query, revision]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), 3200);
    return () => clearTimeout(timer);
  }, [notice]);
  async function copy(id: string) {
    try { await navigator.clipboard.writeText(id); setNotice("copied"); }
    catch { setNotice("copyFailed"); }
  }
  return <>
    <form className="search" onSubmit={event => {
      event.preventDefault();
      setQuery({ ...query, page: 1, search: String(new FormData(event.currentTarget).get("search")).trim() });
    }}>
      <Input name="search" type="search" maxLength={320} aria-label={t.lookup} placeholder={t.lookup} />
      <Button variant="primary" type="submit"><UiSearchIcon />{t.search}</Button>
    </form>
    {readOnly && <p>{t.readonly}</p>}
    {notice && <p role="status">{t[notice]}</p>}
    {error ? <p role="alert">{errorText(error, t)}</p> : !result ? <p role="status">{t.loading}</p> : <>
      <div className="pagination">
        <span>{t.total} {result.total}</span>
        <Button disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>{t.prev}</Button>
        <span>{query.page} / {Math.max(1, Math.ceil(result.total / result.perPage))}</span>
        <Button disabled={query.page * query.perPage >= result.total}
          onClick={() => setQuery({ ...query, page: query.page + 1 })}>{t.next}</Button>
      </div>
      <table>
        <thead><tr>{[t.account, t.registered + " / " + t.last, t.usage, t.override, t.actions]
          .map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{result.users.map(user => {
          const reached = user.used >= user.effective_limit;
          const expired = user.expires_at && Date.parse(user.expires_at) <= Date.now();
          return <tr key={user.user_id}>
            <td><b>{user.email || "—"}</b><div className="uid"><code>{user.user_id}</code>
              <IconButton label={t.copy} icon={<UiCopyIcon />} onClick={() => copy(user.user_id)} /></div></td>
            <td><time data-label={t.registered}>{formatTime(user.created_at, t)}</time>
              <time data-label={t.last}>{formatTime(user.last_sign_in_at, t)}</time></td>
            <td data-label={t.usage} className={reached ? "warning" : ""}>
              <b>{user.used} / {user.effective_limit}</b>
              <progress aria-label={t.usage} max={Math.max(1, user.effective_limit)} value={user.used} />
              {reached && <small>{user.effective_limit ? t.exhausted : t.off}</small>}
            </td>
            <td data-label={t.override}>{user.weekly_limit === null ? t.default : <>
              <b>{user.weekly_limit} {expired && t.ended}</b>
              <small>{user.expires_at ? formatTime(user.expires_at, t) : t.permanent}</small>
              {user.reason && <small>{user.reason}</small>}
            </>}</td>
            <td><div className="row-actions">
              <Button disabled={readOnly} onClick={() => setEdit({ user, reset: false })}>{t.adjust}</Button>
              <Button variant="text" disabled={readOnly} onClick={() => setEdit({ user, reset: true })}>{t.reset}</Button>
            </div></td>
          </tr>;
        })}</tbody>
      </table>
      {!result.users.length && <p>{t.noUsers}</p>}
    </>}
    {!readOnly && edit && <QuotaDialog edit={edit} t={t} close={() => setEdit(undefined)} saved={() => {
      setNotice(edit.reset ? "resetDone" : "saved");
      setEdit(undefined);
      setQuery({ ...query });
    }} />}
  </>;
}
