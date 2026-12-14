import { useEffect, useRef, useState } from "react";
import type { ExtensionContribution } from "./types";
import type { Language } from "../types";
import { ModuleErrorBoundary } from "../components/ModuleErrorBoundary";

export function ExtensionMount({ contribution, lang = "en" }: { contribution: ExtensionContribution; lang?: Language }) {
  const container = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"pending" | "ready" | "error">("pending");
  const [error, setError] = useState("");
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    // A generation owns its own detached root; stale cleanup cannot clear a new page.
    const root = document.createElement("div");
    element.replaceChildren(root);
    let closed = false;
    let dispose: (() => void | Promise<void>) | undefined;
    setError(""); setStatus("pending");
    void Promise.resolve().then(() => closed ? undefined : contribution.mount(root)).then((cleanup) => {
      if (typeof cleanup === "function") {
        if (closed) void Promise.resolve().then(cleanup).catch(console.error);
        else dispose = cleanup;
      }
      if (!closed) setStatus("ready");
    }).catch((caught) => { if (!closed) { setError(caught instanceof Error ? caught.message : String(caught)); setStatus("error"); } });
    return () => { closed = true; root.remove(); if (dispose) void Promise.resolve().then(dispose).catch(console.error); };
  }, [contribution, attempt]);
  const zh = lang === "zh";
  return <ModuleErrorBoundary lang={lang} moduleLabel={contribution.name || (zh ? "插件面板" : "Plugin view")} resetKey={`${contribution.id}:${attempt}`}>
    <div className="df-extension-mount" data-mount-state={status} aria-busy={status === "pending"}>
      <div ref={container} />
      {status === "pending" && <span role="status">{zh ? "正在打开插件…" : "Opening plugin…"}</span>}
      {error && <div className="df-module-error-boundary" role="alert">
        <strong>{zh ? "插件加载遇到问题" : "Plugin failed to load"}</strong>
        <p>{zh ? "你可以重试加载，或在「设置 → 插件」中暂停此插件。" : "You can retry loading, or pause this plugin in Settings → Plugins."}</p>
        <div className="df-module-error-actions">
          <button type="button" className="ui-button ui-button--secondary" onClick={() => setAttempt(value => value + 1)}>{zh ? "重试" : "Retry"}</button>
        </div>
        <details className="df-module-error-details"><summary>{zh ? "技术详情" : "Details"}</summary><pre>{error}</pre></details>
      </div>}
    </div>
  </ModuleErrorBoundary>;
}
