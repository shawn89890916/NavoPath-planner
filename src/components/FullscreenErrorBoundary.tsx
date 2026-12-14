import React from "react";
import type { Language } from "../types";

type Props = {
  children: React.ReactNode;
  lang?: Language;
  onReport?: (error: Error, info: React.ErrorInfo) => void;
};

type State = {
  error: Error | null;
  copied: boolean;
};

function isZh(lang?: Language): boolean {
  if (lang === "zh" || lang === "en") return lang === "zh";
  return typeof navigator !== "undefined" && String(navigator.language || "").toLowerCase().startsWith("zh");
}

function isDarkSurface(): boolean {
  if (typeof document !== "undefined") {
    const rootTheme = document.documentElement.dataset.theme || document.body?.dataset?.navopathBaseTheme;
    if (rootTheme === "dark") return true;
    if (rootTheme === "light") return false;
    if (document.body?.classList?.contains("theme-dark")) return true;
  }
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
}

function restartInSafeMode() {
  if (typeof window === "undefined") return;
  try {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("safe-mode", "1");
    window.location.assign(nextUrl.toString());
  } catch {
    window.location.reload();
  }
}

export class FullscreenErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error, copied: false };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[FullscreenErrorBoundary]", error, info);
    this.props.onReport?.(error, info);
  }

  private copyDiagnostics = () => {
    const err = this.state.error;
    if (!err || typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
    const text = [`NavoPath Error`, `Message: ${String(err.message || err)}`, err.stack ? `Stack:\n${err.stack}` : ""].filter(Boolean).join("\n");
    void navigator.clipboard.writeText(text).then(() => this.setState({ copied: true })).catch(() => undefined);
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    const zh = isZh(this.props.lang);
    const dark = isDarkSurface();
    const bg = dark ? "#1B1B1A" : "#F8F7F3";
    const card = dark ? "#242422" : "#FFFFFF";
    const ink = dark ? "#F1EFEA" : "#1F1E1B";
    const muted = dark ? "#A6A199" : "#6E6A63";
    const border = dark ? "#34332F" : "#E5E0D5";
    const message = String(error.message || error);
    const stack = String(error.stack || "");
    return (
      <main
        role="alert"
        style={{
          minHeight: "100vh", display: "grid", placeItems: "center", padding: 24,
          background: `var(--surface-main, ${bg})`, color: `var(--text-main, ${ink})`,
          fontFamily: "var(--paper-sans, system-ui, -apple-system, sans-serif)",
        }}
      >
        <section style={{ width: "min(520px, 100%)", padding: 24, borderRadius: 14, border: `1px solid var(--border-soft, ${border})`, background: `var(--surface-raised, ${card})`, display: "grid", gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 650 }}>{zh ? "工作区遇到了意外问题" : "NavoPath ran into an unexpected problem"}</h2>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: `var(--text-muted, ${muted})` }}>
            {zh ? "你的数据已尽量保留。可以先尝试重新加载；如果安装插件后出现异常，可停用插件安全重启。" : "Your data is safe. Try reloading first, or restart with plugins paused if this started after installing an extension."}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" onClick={() => window.location.reload()} style={{ padding: "8px 14px", borderRadius: 8, border: `1px solid ${border}`, background: ink, color: bg, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              {zh ? "重新加载" : "Reload"}
            </button>
            <button type="button" onClick={restartInSafeMode} style={{ padding: "8px 14px", borderRadius: 8, border: `1px solid ${border}`, background: "transparent", color: ink, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              {zh ? "停用插件并重启" : "Restart without plugins"}
            </button>
            <button type="button" onClick={this.copyDiagnostics} style={{ padding: "8px 12px", borderRadius: 8, border: `1px solid ${border}`, background: "transparent", color: muted, fontSize: 12, cursor: "pointer" }}>
              {copied ? (zh ? "已复制诊断信息" : "Diagnostics copied") : (zh ? "复制诊断信息" : "Copy diagnostics")}
            </button>
          </div>
          <details style={{ fontSize: 12, color: `var(--text-muted, ${muted})` }}>
            <summary style={{ cursor: "pointer" }}>{zh ? "查看技术详情" : "Technical details"}</summary>
            <pre style={{ marginTop: 8, whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "monospace", fontSize: 11 }}>{message}{stack ? `\n\n${stack}` : ""}</pre>
          </details>
        </section>
      </main>
    );
  }
}
