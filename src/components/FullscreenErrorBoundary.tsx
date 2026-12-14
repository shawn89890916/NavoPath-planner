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
    const message = String(error.message || error);
    const stack = String(error.stack || "");
    return (
      <main
        role="alert"
        className={"workspace-recovery" + (dark ? " workspace-recovery-dark" : "")}
      >
        <section>
          <h2>{zh ? "工作区遇到了意外问题" : "NavoPath ran into an unexpected problem"}</h2>
          <p>
            {zh ? "你的数据已尽量保留。可以先尝试重新加载；如果安装插件后出现异常，可停用插件安全重启。" : "Your data is safe. Try reloading first, or restart with plugins paused if this started after installing an extension."}
          </p>
          <div>
            <button type="button" onClick={() => window.location.reload()}>
              {zh ? "重新加载" : "Reload"}
            </button>
            <button type="button" onClick={restartInSafeMode}>
              {zh ? "停用插件并重启" : "Restart without plugins"}
            </button>
            <button type="button" onClick={this.copyDiagnostics}>
              {copied ? (zh ? "已复制诊断信息" : "Diagnostics copied") : (zh ? "复制诊断信息" : "Copy diagnostics")}
            </button>
          </div>
          <details>
            <summary>{zh ? "查看技术详情" : "Technical details"}</summary>
            <pre>{message}{stack ? `\n\n${stack}` : ""}</pre>
          </details>
        </section>
      </main>
    );
  }
}
