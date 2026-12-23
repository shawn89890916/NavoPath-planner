import { useEffect, useState, type ReactNode } from "react";
import { Button, IconButton, Modal } from "../../components/UiPrimitives";
import { UiCopyIcon } from "../../components/UiIcons";
import { AdminApiError, callAdminAction, errorText } from "../adminApi";
import type { Messages } from "../i18n";
import type { AdminSession } from "../types";

export type Props = { t: Messages; revision: number; session: AdminSession; openQueue: () => void };
export const perPage = 10;
export function useQuery<T>(action: string, params: Record<string, unknown>, revision: number) {
  const [data, setData] = useState<T>();
  const [failure, setFailure] = useState<unknown>();
  const [reload, setReload] = useState(0);
  const key = JSON.stringify(params);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setFailure(undefined);
    callAdminAction<T>(action, JSON.parse(key)).then(value => {
      if (active) setData(value);
    }).catch(error => { if (active) setFailure(error); });
    return () => { active = false; };
  }, [action, key, revision, reload]);
  return { data, failure, refresh: () => setReload(n => n + 1) };
}

export { errorText };

export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [done, setDone] = useState(false);
  function reset() { setError(undefined); setDone(false); }
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    reset();
    try { await task(); setDone(true); }
    catch (e) { setError(e); }
    finally { setBusy(false); }
  }
  return { busy, error, done, run, reset };
}

export async function githubJson(url: string) {
  const response = await fetch(url, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new AdminApiError(response.status);
  return response.json();
}
export function githubError(e: unknown, t: Messages) {
  return e instanceof AdminApiError && [403, 429].includes(e.status) ? t.rateLimit : t.offline;
}

export function Tabs<T extends string>({ items, value, change }: {
  items: [T, string][]; value: T; change: (item: T) => void;
}) {
  return <div className="section-tabs">{items.map(([id, label]) =>
    <Button key={id} variant="ghost" aria-pressed={value === id} onClick={() => change(id)}>{label}</Button>)}</div>;
}

export function Copy({ t, text }: { t: Messages; text: string }) {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setNotice(""), 2000);
    return () => clearTimeout(timer);
  }, [notice]);
  return <span className="copy-value"><code>{text}</code>
    <IconButton icon={<UiCopyIcon />} label={t.copyValue} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setNotice(t.copyOk); }
      catch { setNotice(t.copyError); }
    }} />{notice && <small role="status">{notice}</small>}</span>;
}

export function Pager({ t, total, page, change, showCount = true }: {
  t: Messages; total: number; showCount?: boolean; page: number; change: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  return <div className="pagination"><span>{showCount && <>{t.count} {total}</>}</span>
    <Button disabled={page <= 1} onClick={() => change(page - 1)}>{t.prev}</Button>
    <span>{page} / {pages}</span>
    <Button disabled={page >= pages} onClick={() => change(page + 1)}>{t.next}</Button></div>;
}

export function Grid({ t, columns, rows, unavailable }: { t: Messages; columns: string[]; rows: ReactNode[][]; unavailable?: boolean }) {
  if (unavailable) return <p role="status">{t.diagnosticsUnavailable}</p>;
  if (!rows.length) return <p>{t.none}</p>;
  return <table className="records"><thead><tr>{columns.map(c => <th scope="col" key={c}>{c}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) =>
      <td key={columns[j]} data-label={columns[j]}>{cell ?? "—"}</td>)}</tr>)}</tbody></table>;
}

export function Confirm({ title, t, close, children, execute }: {
  title: string; t: Messages; close: () => void; children: ReactNode; execute: () => Promise<void>;
}) {
  const task = useTask();
  const cancel = () => { if (!task.busy) close(); };
  return <Modal label={title} onClose={cancel} onKeyDown={e => { if (e.key === "Escape") cancel(); }}>
    <h2>{title}</h2>{children}
    {!!task.error && <p role="alert">{errorText(task.error, t)}</p>}
    <div className="actions"><Button disabled={task.busy} onClick={cancel}>{t.cancel}</Button>
      <Button variant="primary" pending={task.busy} onClick={() => task.run(execute)}>{t.confirm}</Button></div>
  </Modal>;
}

export function Json({ value }: { value: unknown }) {
  return <pre tabIndex={0}><code>{JSON.stringify(value, null, 2)}</code></pre>;
}
