import { useState } from "react";
import baseline from "../../../public/extensions/catalog.json";
import { Button, Input } from "../../components/UiPrimitives";
import { OFFICIAL_SOURCE, publicHttps, validateManifest } from "../../extensions/packages";
import type { CatalogEntry } from "../../extensions/types";
import { callAdminAction } from "../adminApi";
import { formatTime, type Messages } from "../i18n";
import type { ExtensionSubmission, Page } from "../types";
import { Confirm, Copy, githubError, githubJson, Json, Pager, perPage, errorText, Tabs, useQuery, useTask, type Props } from "./shared";

type Entry = Pick<CatalogEntry, "manifest" | "sha256" | "downloadUrl">;
function catalog(entries: Entry[]) {
  return new Map(entries.map(entry => {
    const manifest = validateManifest(entry.manifest);
    if (!/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error();
    return [manifest.id, { manifest, downloadUrl: publicHttps(entry.downloadUrl), sha256: entry.sha256 }];
  }));
}
const local = catalog(baseline.packages as Entry[]);

function Catalog({ t }: { t: Messages }) {
  const [remote, setRemote] = useState<typeof local>();
  const [kind, setKind] = useState("");
  const [api, setApi] = useState("");
  const [search, setSearch] = useState("");
  const task = useTask();
  const ids = new Set([...local.keys(), ...(remote?.keys() ?? [])]);
  const rows = [...ids].map(id => {
    const previous = local.get(id);
    const online = remote?.get(id);
    const entry = online ?? previous!;
    const diff = !remote ? "" : !online ? t.localOnly : !previous ? t.remoteOnly :
      [online.manifest.version !== previous.manifest.version && t.version, online.sha256 !== previous.sha256 && "SHA-256"]
        .filter(Boolean).join(" · ");
    return { ...entry, previous, diff };
  });
  const results = rows.filter(({ manifest: m }) => (!kind || m.kind === kind) && (!api || String(m.apiVersion) === api)
    && [m.id, m.name, m.author].some(field => field.toLowerCase().includes(search.trim().toLowerCase())));
  return <>
    <div className="bar">
      <Input aria-label={t.filter} placeholder={t.filter} type="search" value={search} onChange={e => setSearch(e.target.value)} />
      <select aria-label={t.kind} value={kind} onChange={e => setKind(e.target.value)}>
        <option value="">{t.kind} · {t.all}</option><option value="plugin">{t.plugin}</option><option value="theme">{t.theme}</option>
      </select>
      <select aria-label="API" value={api} onChange={e => setApi(e.target.value)}>
        <option value="">API · {t.all}</option><option value="1">v1</option><option value="2">v2</option>
      </select>
      <Button pending={task.busy} onClick={() => task.run(async () => {
        const data = await githubJson(OFFICIAL_SOURCE.url);
        if (!Array.isArray(data?.packages) || !data.packages.length) throw new Error();
        setRemote(catalog(data.packages));
      })}>{task.busy ? t.loading : t.fetchCatalog}</Button>
    </div>
    {!!task.error && <p role="alert">{githubError(task.error, t)}</p>}
    <p>{t.baseline} {local.size} {remote && <> · {t.live} {remote.size} · {t.diff} {rows.filter(r => r.diff).length}</>} · {t.count} {results.length}</p>
    {results.map(({ manifest: m, downloadUrl, sha256, diff, previous }) =>
      <details className="entry" key={m.id}>
        <summary><span><b>{m.name}</b><code>{m.id}</code></span>
          <span>{t[m.kind]} · API v{m.apiVersion}</span><span>{m.version}</span><span>{m.author}</span>
          {diff && <strong className="warning">{diff}</strong>}</summary>
        <div className="detail">
          <span>{t.minimum} {m.minAppVersion} · {t.platforms} {m.platforms.join(" / ")}</span>
          <div>SHA-256 <Copy t={t} text={sha256} /></div>
          <div>{t.download} <a href={downloadUrl} rel="noreferrer" target="_blank">{downloadUrl}</a></div>
          {diff && previous && <div>{t.baseline} {previous.manifest.version} <Copy t={t} text={previous.sha256} /></div>}
        </div>
      </details>)}
    {!results.length && <p>{t.none}</p>}
  </>;
}

type Status = ExtensionSubmission["status"];
const transitions: Record<Status, Status[]> = {
  pending: ["approved", "rejected", "archived"], approved: ["published", "rejected", "archived"],
  rejected: ["pending", "archived"], published: ["archived"], archived: [],
};
function Queue({ t, revision, session }: Props) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [edit, setEdit] = useState<{ row: ExtensionSubmission; target: Status }>();
  const [reviewNote, setReviewNote] = useState("");
  const [done, setDone] = useState(false);
  const { data, failure, refresh } = useQuery<Page<ExtensionSubmission>>("extensions.list_submissions", { page, perPage, status }, revision);
  const labels = { pending: t.pendingReview, approved: t.approved, rejected: t.rejected, published: t.published, archived: t.archived };
  const verbs = { pending: t.reopen, approved: t.approve, rejected: t.reject, published: t.publish, archived: t.archive };
  const reviewer = session.actor.role === "reviewer";
  return <>
    <div className="bar"><select aria-label={t.status} value={status} onChange={e => {
      setPage(1); setStatus(e.target.value); setDone(false);
    }}><option value="">{t.status} · {t.all}</option>
      {Object.entries(labels).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></div>
    {done && <p role="status">{t.done}</p>}
    {failure ? <p role="alert">{errorText(failure, t)}</p> : !data ? <p>{t.loading}</p> : <>
      <Pager t={t} total={data.total} page={page} change={setPage} />
      {!data.rows.length && <p>{t.none}</p>}
      {data.rows.map(row => <details className="entry" key={row.id}>
        <summary><span><b>{row.name}</b><code>{row.extension_id}</code></span><span>{labels[row.status]}</span>
          <span>{row.version}</span><span>{row.author}</span><time>{formatTime(row.created_at, t)}</time></summary>
        <div className="detail">
          <div className="bar">{transitions[row.status].filter(target => !reviewer ||
            (row.status === "pending" && target !== "archived")).map(target =>
            <Button key={target} onClick={() => { setEdit({ row, target }); setReviewNote(""); setDone(false); }}>
              {verbs[target]}</Button>)}</div>
          <div>ID <code>{row.id}</code> · {t[row.kind]} · API v{row.api_version}</div>
          <div>SHA-256 <Copy t={t} text={row.sha256} /></div>
          <div>{t.download} <code>{row.package_url || "—"}</code></div>
          <div>{t.reviewed} {formatTime(row.reviewed_at, t)} · {row.reviewed_by || "—"}</div>
          <div>{t.note} {row.review_note || "—"}</div>
          <b>manifest.json</b><Json value={row.manifest} /><b>{t.report}</b><Json value={row.validation_report} />
        </div>
      </details>)}
    </>}
    {edit && <Confirm title={verbs[edit.target]} t={t} close={() => setEdit(undefined)} execute={async () => {
      await callAdminAction("extensions.review_submission", { submissionId: edit.row.id, status: edit.target, reviewNote });
      setEdit(undefined); setDone(true);
      if (status && data?.rows.length === 1 && page > 1) setPage(page - 1);
      else refresh();
    }}>
      <p>{edit.row.name} · {labels[edit.row.status]} → {labels[edit.target]}</p>
      <label>{t.note} ({t.optional})<textarea maxLength={2000} value={reviewNote} onChange={e => setReviewNote(e.target.value)} /></label>
    </Confirm>}
  </>;
}

export default function ExtensionsView(props: Props) {
  const { t } = props;
  const [view, setView] = useState<"catalog" | "submissions">(
    new URLSearchParams(location.search).get("view") === "submissions" ? "submissions" : "catalog");
  return <>
    <Tabs items={[["catalog", t.catalog], ["submissions", t.queue]]} value={view} change={next => {
      setView(next);
      history.replaceState(null, "", next === "catalog" ? "/extensions" : "/extensions?view=submissions");
    }} />
    {view === "catalog" ? <Catalog t={t} /> : <Queue {...props} />}
  </>;
}
