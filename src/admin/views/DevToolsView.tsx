import { useEffect, useRef, useState } from "react";
import { Button, Input } from "../../components/UiPrimitives";
import { APP_VERSION, compatibility, MAX_PACKAGE_BYTES, publicHttps, readPackage, sha256, validateManifest } from "../../extensions/packages";
import { v2PreviewCapabilities } from "../../extensions/v2PreviewPolicy";
import { callAdminAction } from "../adminApi";
import type { Messages } from "../i18n";
import type { McpProbeResult } from "../types";
import { Copy, Json, errorText, Tabs, useTask, type Props } from "./shared";

export function svgIconDataUrl(svg: string): string {
  const source = svg.replace(/^(\s*<svg)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^'">])*)>/i, (tag, start, attrs: string) => {
    const names = attrs.replace(/"[^"]*"|'[^']*'/g, "");
    return /\sxmlns\s*=/.test(names) ? tag : start + ' xmlns="http://www.w3.org/2000/svg"' + attrs + ">";
  });
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source);
}

const platforms = ["desktop", "web", "mobile"] as const;
function endpoint(value: string) {
  const url = new URL(publicHttps(value));
  if (!url.hostname.includes(".") || /(?:\.localhost|\.test|\.invalid|\.\d+|\.)$/i.test(url.hostname)) throw new Error();
  return url.href;
}
async function inspect(source: File | string) {
  if (typeof source !== "string" && source.size > MAX_PACKAGE_BYTES) throw new Error("Package exceeds 20 MiB");
  const bytes = typeof source === "string" ? new TextEncoder().encode(source) : new Uint8Array(await source.arrayBuffer());
  const { manifest, files } = await readPackage(bytes);
  const digest = await sha256(bytes);
  const results = platforms.map(platform => ({ platform, issue: compatibility(manifest, platform) }));
  const icon = manifest.icon ? files[manifest.icon].data : "";
  return { manifest, digest, results, icon, names: Object.keys(files), size: bytes.byteLength };
}

function Validator({ t, openQueue }: Props) {
  const [source, setSource] = useState<File | string>("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof inspect>>>();
  const [issue, setIssue] = useState("");
  const [badUrl, setBadUrl] = useState(false);
  const task = useTask();
  const choose = (input: File | string) => {
    if (task.busy || input === source) return;
    task.reset(); setResult(undefined); setIssue(""); setBadUrl(false); setSource(input);
  };
  useEffect(() => {
    if (!source) return;
    let active = true;
    const timer = setTimeout(() => {
      inspect(source).then(value => { if (active) setResult(value); }).catch(e => {
        if (active) setIssue(e instanceof SyntaxError ? "JSON" : String(e.message || "").slice(0, 180));
      });
    }, typeof source === "string" ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [source]);
  const m = result?.manifest;
  return <>
    <label className="drop" onDragOver={e => e.preventDefault()} onDrop={e => {
      e.preventDefault();
      if (e.dataTransfer.files[0]) choose(e.dataTransfer.files[0]);
    }}>
      <b>{t.drop}</b><small>20 MiB · NavoPath {APP_VERSION}</small>
      <input type="file" disabled={task.busy} accept=".navopackage.json,.zip" onChange={e => {
        const file = e.target.files?.[0];
        if (file) choose(file);
        e.target.value = "";
      }} />
      {typeof source !== "string" && <code>{source.name}</code>}
    </label>
    <label>{t.paste}<textarea rows={4} disabled={task.busy} spellCheck={false} value={typeof source === "string" ? source : ""}
      onChange={e => choose(e.target.value)} /></label>
    {issue ? <p role="alert">{t.invalidPackage} {issue}</p> : source && !result && <p role="status">{t.loading}</p>}
    {result && m && <section>
      <h2 className="segment">
        {result.icon && <img className="package-icon" alt="" width="36" height="36"
          src={svgIconDataUrl(result.icon)} />}
        {m.name} <small>{t.valid}</small>
      </h2>
      <p>{m.id} · {t[m.kind]} · {m.version} · API v{m.apiVersion} · {m.author}</p>
      <div>{t.size} {result.size.toLocaleString()} B · SHA-256 <Copy text={result.digest} t={t} /></div>
      <div className="bar">{result.results.map(({ platform, issue }) =>
        <span key={platform} className={issue ? "warning" : ""}>{platform} · {issue || t.compatible}</span>)}</div>
      <details className="entry"><summary>{t.files} ({result.names.length})</summary><Json value={result.names} /></details>
      <details className="entry"><summary>manifest.json</summary><Json value={m} /></details>
      <form onSubmit={e => {
        e.preventDefault();
        if (task.done) return;
        const value = String(new FormData(e.currentTarget).get("url") ?? "").trim();
        let packageUrl = "";
        try { if (value) packageUrl = endpoint(value); }
        catch { setBadUrl(true); return; }
        setBadUrl(false);
        void task.run(async () => {
          await callAdminAction("extensions.create_submission", {
            extensionId: m.id, name: m.name, version: m.version, kind: m.kind, apiVersion: m.apiVersion, author: m.author,
            packageUrl, manifest: m, sha256: result.digest, validationReport: {
              appVersion: APP_VERSION, size: result.size, fileCount: result.names.length, compatibility: result.results,
            },
          });
        });
      }}>
        <label>{t.optionalUrl}<Input type="url" maxLength={2000} name="url" placeholder="https://" disabled={task.busy || task.done} /></label>
        {badUrl && <p role="alert">{t.invalidUrl}</p>}
        {!!task.error && <p role="alert">{errorText(task.error, t)}</p>}
        {task.done ? <div className="bar"><span role="status">{t.submitted}</span><Button onClick={openQueue}>{t.openQueue}</Button></div>
          : <Button type="submit" variant="primary" pending={task.busy}>{t.submit}</Button>}
      </form>
    </section>}
  </>;
}

function Generator({ t }: { t: Messages }) {
  const [meta, setMeta] = useState({ id: "daily-notes", name: "Daily Notes", author: "Developer", version: "1.0.0",
    description: "Daily workspace notes", minAppVersion: APP_VERSION });
  const [permissions, setPermissions] = useState<string[]>([]);
  const manifest = { ...meta, kind: "plugin", apiVersion: 2, main: "main.js", platforms, permissions };
  const fields = { id: "ID", name: t.name, author: t.author, version: t.version, description: t.description, minAppVersion: t.minimum };
  let valid = true;
  try { validateManifest(manifest); } catch { valid = false; }
  const json = JSON.stringify(manifest, null, 2);
  return <div className="generator">
    <div>
      <h3>{t.metadata}</h3>
      <div className="field-pair">{(Object.keys(meta) as (keyof typeof meta)[]).map(key =>
        <label key={key}>{fields[key]}<Input maxLength={200} value={meta[key]} onChange={e => setMeta({ ...meta, [key]: e.target.value })} /></label>)}</div>
      <h3>{t.capabilities} · {permissions.length} / {v2PreviewCapabilities.length}</h3>
      <div className="capabilities">{v2PreviewCapabilities.map(name =>
        <label className="check" key={name}><input type="checkbox" checked={permissions.includes(name)}
          onChange={e => setPermissions(e.target.checked ? [...permissions, name] : permissions.filter(k => k !== name))} />
          <code>{name}</code></label>)}</div>
    </div>
    <section>
      <h3>manifest.json</h3>
      <Json value={manifest} />
      {valid ? <div className="copy-json"><Copy text={json} t={t} /></div> : <p role="alert">{t.bad}</p>}
    </section>
  </div>;
}

// Only display the documented scalar fields. Never render a raw probe response.
function cleanSummary(data: McpProbeResult, secret: string) {
  const safe = (v: unknown) => typeof v === "string" && (!secret || !v.includes(secret)) && !/bearer\s/i.test(v) ? v : undefined;
  const strings = (v: unknown) => Array.isArray(v) ? v.map(safe).filter(Boolean) : undefined;
  return {
    resource: safe(data.resource), authorizationServers: strings(data.authorizationServers),
    protocolVersion: safe(data.protocolVersion), serverInfo: data.serverInfo ?
      { name: safe(data.serverInfo.name), version: safe(data.serverInfo.version) } : undefined,
    toolCount: typeof data.toolCount === "number" ? data.toolCount : undefined, toolNames: strings(data.toolNames),
  };
}
function Probe({ t, session }: Props) {
  const password = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState("metadata");
  const [url, setUrl] = useState(session.env.mcpEndpoint);
  const [bad, setBad] = useState(false);
  const [result, setResult] = useState<{ status: number; ok: boolean; latencyMs: number; summary: ReturnType<typeof cleanSummary> }>();
  const task = useTask();
  useEffect(() => {
    const field = password.current;
    return () => { if (field) field.value = ""; };
  }, []);
  return <form className="probe" autoComplete="off" onSubmit={e => {
    e.preventDefault();
    setResult(undefined); task.reset();
    try { endpoint(url); } catch { setBad(true); return; }
    setBad(false);
    const bearerToken = password.current?.value.trim() ?? "";
    if (password.current) password.current.value = "";
    void task.run(async () => {
      const data = await callAdminAction<McpProbeResult>("devtools.probe_mcp", { mode, endpoint: url, bearerToken });
      if (!Number.isInteger(data.status) || !Number.isFinite(data.latencyMs)) throw new Error();
      setResult({ status: data.status, ok: data.ok === true, latencyMs: data.latencyMs, summary: cleanSummary(data, bearerToken) });
    });
  }}>
    <fieldset disabled={task.busy}>
      <label>{t.endpoint}<Input type="url" value={url} required maxLength={2048} onChange={e => {
        setUrl(e.target.value); setResult(undefined);
        if (password.current) password.current.value = "";
      }} /></label>
      <label>{t.mode}<select value={mode} onChange={e => { setMode(e.target.value); setResult(undefined); }}>
        {["metadata", "initialize", "tools_list"].map(m => <option key={m}>{m}</option>)}</select></label>
      <label>{t.temporary}<Input ref={password} type="password" autoComplete="off" maxLength={8192} /></label>
      <Button variant="primary" type="submit" pending={task.busy}>{task.busy ? t.loading : t.send}</Button>
    </fieldset>
    {bad && <p role="alert">{t.invalidUrl}</p>}
    {!!task.error && <p role="alert">{errorText(task.error, t)}</p>}
    {result && <>
      <h2 className={result.ok ? "" : "warning"}>HTTP {result.status} · {result.ok ? t.online : t.unavailable}</h2>
      <p>{t.latency} {result.latencyMs} ms</p>
      {Object.values(result.summary).some(v => v !== undefined) && <Json value={result.summary} />}
    </>}
  </form>;
}

export default function DevToolsView(props: Props) {
  const [view, setView] = useState<"validator" | "generator" | "probe">("validator");
  const { t } = props;
  return <>
    <Tabs items={[["validator", t.validator], ["generator", t.generator], ["probe", t.probe]]} value={view} change={setView} />
    {view === "validator" ? <Validator {...props} /> : view === "generator" ? <Generator t={t} /> : <Probe {...props} />}
  </>;
}
