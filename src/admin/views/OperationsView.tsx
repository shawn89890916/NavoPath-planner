import { useEffect, useState } from "react";
import { version } from "../../../package.json";
import { Button, Input } from "../../components/UiPrimitives";
import { callAdminAction } from "../adminApi";
import { formatTime, type Messages } from "../i18n";
import type { AuditLogRow, Page, PlatformConfigRow } from "../types";
import { githubError, githubJson, Grid, Json, Pager, perPage, errorText, Tabs, useQuery, useTask, type Props } from "./shared";

const required = ["beta.yml", "latest.yml", "NavoPath-Setup.exe", "NavoPath-Setup.exe.blockmap", "NavoPath-Portable.exe"];
type Release = { tag_name: string; prerelease: boolean; draft: boolean; published_at: string; assets: { name: string }[] };
function Releases({ t }: { t: Messages }) {
  const [beta, setBeta] = useState<Release>();
  const task = useTask();
  const missing = required.filter(name => !beta?.assets.some(asset => asset.name === name));
  return <>
    <h2>{t.beta}</h2>
    <div className="bar">
      <span>{t.localVersion} <b>{version}</b></span>
      <Button pending={task.busy} onClick={() => task.run(async () => {
        setBeta(undefined);
        const releases: Release[] = await githubJson("https://api.github.com/repos/shawn89890916/NavoPath-planner/releases?per_page=8");
        const latest = releases.filter(r => r.prerelease && !r.draft && /^v?\d+\.\d+\.\d+-beta[.-]/i.test(r.tag_name))
          .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))[0];
        setBeta(latest);
      })}>{task.busy ? t.loading : t.checkRelease}</Button>
    </div>
    {!!task.error && <p role="alert">{githubError(task.error, t)}</p>}
    {task.done && (!beta ? <p>{t.noBeta}</p> : <div className="detail">
      <b>{beta.tag_name} · {formatTime(beta.published_at, t)}</b>
      <span className={missing.length ? "warning" : ""}>{missing.length ? t.missing + " · " + missing.join(", ") : t.complete}</span>
      <code>{required.filter(name => !missing.includes(name)).join(" · ")}</code>
    </div>)}
  </>;
}

const platforms = ["web", "desktop", "mobile"];
const categories = ["feature_flag", "announcement", "release", "ai_quota"];
const core = [
  ["ai_managed_weekly_limit", "ai_quota", "weekly"],
  ["global_announcement", "announcement", "announcement"],
  ["plugin_runtime_v2_preview", "feature_flag", "preview"],
  ["desktop_beta_channel", "release", "channel"],
] as const;
type Value = PlatformConfigRow["value"];
function validate(value: unknown): asserts value is Value {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    new TextEncoder().encode(JSON.stringify(value)).length > 32768) throw new Error();
}

function ConfigForm({ t, row, readOnly, quotaEditable, custom, existing, save }: {
  t: Messages; row: Pick<PlatformConfigRow, "key" | "category" | "value" | "description">;
  readOnly: boolean; quotaEditable: boolean; custom?: boolean; existing?: string[]; save: (entry: typeof row) => void;
}) {
  const [validation, setValidation] = useState("");
  const task = useTask();
  const v = row.value;
  const text = (name: string) => typeof v[name] === "string" ? v[name] as string : "";
  const choices = (name: string, label: string, options: string[]) => <label>{label}
    <select name={name} defaultValue={text(name) || options[0]}>
      {options.map(x => <option key={x}>{x}</option>)}
    </select></label>;
  const localDateTime = (name: string) => {
    const d = new Date(text(name));
    return Number.isFinite(d.getTime()) ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
  };
  return <form className="config-form" onChange={() => { task.reset(); setValidation(""); }} onSubmit={event => {
    event.preventDefault();
    if (readOnly) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const str = (key: string) => String(fields.get(key) ?? "").trim();
    const enabled = fields.has("enabled");
    let { key, description, category } = row;
    let value: Value;
    if (custom) {
      key = str("key");
      description = str("description");
      category = str("category") as typeof category;
      if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(key) || existing?.includes(key) || core.some(([id]) => id === key)) { setValidation(t.bad); return; }
      try { value = JSON.parse(str("json")); } catch { setValidation(t.invalidJson); return; }
    } else if (key === "ai_managed_weekly_limit") {
      const limit = Number(str("limit"));
      if (!Number.isInteger(limit) || limit < 0 || limit > 10000) { setValidation(t.bad); return; }
      value = { ...v, limit };
    } else if (key === "global_announcement") {
      const targets = fields.getAll("platforms");
      if (enabled && (!targets.length || (!str("zh") && !str("en")))) { setValidation(t.bad); return; }
      const starts = str("startsAt"), ends = str("endsAt");
      const since = starts ? Date.parse(starts) : null, until = ends ? Date.parse(ends) : null;
      if ((since !== null && !Number.isFinite(since)) || (until !== null && !Number.isFinite(until)) ||
          (since !== null && until !== null && since >= until)) { setValidation(t.bad); return; }
      value = { ...v, publishedRevision: enabled ? crypto.randomUUID() : null, startsAt: since === null ? null : new Date(since).toISOString(), endsAt: until === null ? null : new Date(until).toISOString(), enabled, severity: str("severity"), platforms: targets, zh: str("zh"), en: str("en") };
    } else if (key === "plugin_runtime_v2_preview") {
      value = { ...v, enabled, rollout: str("rollout") };
    } else {
      value = { ...v, enabled, latestBetaTag: str("latestBetaTag"), notes: str("notes") };
    }
    try { validate(value); } catch { setValidation(t.invalidJson); return; }
    if (!quotaEditable && (key === "ai_managed_weekly_limit" || category === "ai_quota")) { setValidation(t.bad); return; }
    const entry = { key, category, description, value };
    void task.run(async () => {
      await callAdminAction("ops.upsert_config", entry);
      if (custom && !row.key) form.reset();
      save(entry);
    });
  }}>
    <fieldset disabled={readOnly || task.busy || (!quotaEditable && (row.key === "ai_managed_weekly_limit" || row.category === "ai_quota"))}>
      {custom ? <>
        <div className="field-pair">
          <label>Key<Input name="key" required maxLength={80} pattern="[a-z0-9][a-z0-9._\-]{0,79}" readOnly={!!row.key} defaultValue={row.key} /></label>
          <label>{t.category}<select name="category" defaultValue={row.category}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        <label>{t.description}<Input name="description" maxLength={500} defaultValue={row.description} /></label>
        <label>JSON · 32 KiB<textarea required rows={6} name="json" defaultValue={JSON.stringify(v, null, 2)} /></label>
      </> : row.key === "ai_managed_weekly_limit" ?
        <label>{t.limit}<Input type="number" min={0} max={10000} required step={1} name="limit" defaultValue={Number(v.limit)} /></label> :
        <>
          <label className="check"><input type="checkbox" name="enabled" defaultChecked={v.enabled === true && (row.key !== "global_announcement" || typeof v.publishedRevision === "string")} />{row.key === "global_announcement" ? "发布 / Publish" : t.enabled}</label>
          {row.key === "global_announcement" ? <>
            {choices("severity", t.severity, ["info", "warning", "critical"])}
            <div className="field-pair">
              <label>开始 / Starts (local)<input type="datetime-local" name="startsAt" defaultValue={localDateTime("startsAt")} /></label>
              <label>结束 / Ends (local)<input type="datetime-local" name="endsAt" defaultValue={localDateTime("endsAt")} /></label>
            </div>
            <div className="field-pair">{["zh", "en"].map(lang =>
              <label key={lang}>{lang === "zh" ? "中文" : "English"}<textarea name={lang} rows={4} defaultValue={text(lang)} /></label>)}</div>
            <div className="bar">{t.platforms}{platforms.map(p => <label key={p} className="check">
              <input type="checkbox" name="platforms" value={p} defaultChecked={Array.isArray(v.platforms) && v.platforms.includes(p)} />{p}</label>)}</div>
          </> : row.key === "plugin_runtime_v2_preview" ? choices("rollout", t.rollout, ["beta", "all", "off"]) : <>
            <label>Latest Beta tag<Input name="latestBetaTag" maxLength={128} defaultValue={text("latestBetaTag")} /></label>
            <label>{t.notes}<textarea name="notes" rows={4} defaultValue={text("notes")} /></label>
          </>}
        </>}
      <Button type="submit" variant="primary" pending={task.busy}>{task.busy ? t.loading : t.save}</Button>
    </fieldset>
    {validation && <p role="alert">{validation}</p>}
    {!!task.error && <p role="alert">{errorText(task.error, t)}</p>}
    {task.done && <p role="status">{t.configSaved}</p>}
  </form>;
}

function Config({ t, session, revision }: Props) {
  const [rows, setRows] = useState<PlatformConfigRow[]>();
  const [error, setError] = useState<unknown>();
  const readOnly = session.actor.role === "reviewer";
  useEffect(() => {
    let active = true;
    setRows(undefined); setError(undefined);
    async function load() {
      const result: PlatformConfigRow[] = [];
      for (let page = 1; active; page++) {
        const data = await callAdminAction<Page<PlatformConfigRow>>("ops.get_config", { page, perPage: 50 });
        result.push(...data.rows);
        if (!data.rows.length || result.length >= data.total) break;
      }
      if (active) setRows(result);
    }
    load().catch(e => { if (active) setError(e); });
    return () => { active = false; };
  }, [revision]);
  if (error) return <p role="alert">{errorText(error, t)}</p>;
  if (!rows) return <p>{t.loading}</p>;
  const defaults: Value[] = [{ limit: session.env.defaultLimit }, { severity: "info", platforms: ["web", "desktop"] },
    { enabled: true, rollout: "beta" }, { enabled: true }];
  function save(entry: Pick<PlatformConfigRow, "key" | "category" | "description" | "value">) {
    setRows(old => [...(old ?? []).filter(r => r.key !== entry.key),
      { ...entry, updated_at: new Date().toISOString(), updated_by: session.actor.userId }]);
  }
  return <>
    <h2>{t.configTab}</h2>
    {readOnly && <p>{t.readOnly}</p>}
    {core.map(([key, category, title], i) => {
      const row = rows.find(r => r.key === key) ?? { key, category, description: "", value: defaults[i] };
      return <details key={key} className="entry config-entry" open={i === 0}>
        <summary><b>{t[title]}</b><code>{key}</code>
          <span>{i === 0 ? String(row.value.limit) : row.value.enabled ? t.enabled : t.disabled}</span></summary>
        <ConfigForm t={t} quotaEditable={session.actor.role === "owner"} row={row} readOnly={readOnly} save={save} />
      </details>;
    })}
    <h2>{t.custom}</h2>
    {rows.filter(row => !core.some(([id]) => id === row.key)).map(row => <details key={row.key} className="entry config-entry">
      <summary><b>{row.key}</b><span>{row.category}</span><span>{row.description}</span></summary>
      <ConfigForm t={t} quotaEditable={session.actor.role === "owner"} custom row={row} readOnly={readOnly} save={save} />
    </details>)}
    <details className="entry"><summary><b>{t.add}</b></summary>
      <ConfigForm t={t} quotaEditable={session.actor.role === "owner"} custom existing={rows.map(r => r.key)} row={{ key: "", category: "feature_flag", description: "", value: {} }} readOnly={readOnly} save={save} />
    </details>
  </>;
}

// Restrict audit output to fields emitted by the known admin write actions.
function auditPayload(payload: AuditLogRow["payload"]) {
  const allowed = ["weekly_limit", "expires_at", "week_start", "extension_id", "version", "sha256", "status", "category", "limit"];
  return Object.fromEntries(Object.entries(payload).filter(([k, v]) => allowed.includes(k) &&
    (v === null || typeof v === "number" || (typeof v === "string" && !/bearer\s/i.test(v)))));
}
function Audit({ t, revision }: Props) {
  const [page, setPage] = useState(1);
  const { data, failure } = useQuery<Page<AuditLogRow>>("ops.list_audit_logs", { page, perPage }, revision);
  if (failure) return <p role="alert">{errorText(failure, t)}</p>;
  if (!data) return <p>{t.loading}</p>;
  return <>
    <Pager t={t} page={page} change={setPage} total={data.total} />
    <Grid t={t} columns={[t.time, t.actions, t.operator, t.target, "Payload"]} rows={data.rows.map(r => [
      formatTime(r.created_at, t), r.action, r.actor_email || r.actor_user_id, <>{r.target_type}<small>{r.target_id}</small></>,
      <Json value={auditPayload(r.payload)} />,
    ])} />
  </>;
}

export default function OperationsView(props: Props) {
  const [view, setView] = useState<"config" | "audit">("config");
  const { t } = props;
  return <>
    <Tabs value={view} change={setView} items={[["config", t.configTab], ["audit", t.audit]]} />
    {view === "audit" ? <Audit {...props} /> : <><Releases t={t} /><Config {...props} /></>}
  </>;
}
