import React from "react";
import type { Language } from "../types";

type Props = {
  children: React.ReactNode;
  lang?: Language;
  moduleLabel?: string;
  resetKey?: string | number;
};

type State = {
  error: Error | null;
};

function resolveBoundaryLang(lang?: Language): Language {
  if (lang === "zh" || lang === "en") return lang;
  if (typeof navigator !== "undefined" && String(navigator.language || "").toLowerCase().startsWith("zh")) return "zh";
  return "en";
}

export class ModuleErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[ModuleErrorBoundary]", this.props.moduleLabel || "module", error, info);
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const zh = resolveBoundaryLang(this.props.lang) === "zh";
    return (
      <section className="df-module-error-boundary" role="alert">
        <strong>
          {this.props.moduleLabel
            ? (zh ? `${this.props.moduleLabel}暂时无法显示` : `${this.props.moduleLabel} could not load`)
            : (zh ? "此区域暂时无法显示" : "This section could not load")}
        </strong>
        <p>{zh ? "其他内容不受影响，你可以点击重试。" : "The rest of the workspace is unaffected. Retry loading this section."}</p>
        <div className="df-module-error-actions">
          <button type="button" className="ui-button ui-button--secondary" onClick={() => this.setState({ error: null })}>
            {zh ? "重试" : "Retry"}
          </button>
        </div>
        <details className="df-module-error-details">
          <summary>{zh ? "技术详情" : "Details"}</summary>
          <pre>{String(error.message || error)}</pre>
        </details>
      </section>
    );
  }
}
