import { SettingDisclosure, SettingSelect } from "./SettingsControls";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Language, McpTokenMetadata, McpTokenScopeMode, WorkspaceInfo } from "../types";
import { EmptyState } from "./EmptyState";
import { Button, Input } from "./UiPrimitives";
import { WorkspaceIcon, workspaceDisplayTitle } from "../workspaceIcons";

import { mcpEndpoint as MCP_ENDPOINT } from "../connectionGateway";
import { configuredChatGptMcp } from "../mcpChatGptConnection";

const ChatGptMcpConnection = lazy(() => import("./ChatGptMcpConnection"));

function scopeBadgeLabel(token: McpTokenMetadata, lang: Language, workspaces: WorkspaceInfo[]): string {
  const zh = lang === "zh";
  if (token.scopeMode === "default") return zh ? "仅默认空间" : "Default only";
  if (token.scopeMode === "workspace") {
    const matched = workspaces.find((item) => item.id === token.workspaceId);
    const title = token.workspaceTitle || (matched ? workspaceDisplayTitle(matched, lang) : token.workspaceId?.slice(0, 8) || "");
    return zh ? `仅「${title}」` : `"${title}" only`;
  }
  return zh ? "全部空间" : "All workspaces";
}

export default function McpTokenManager({
  lang,
  signedIn = false,
  authEmail = "",
  workspaces = [],
  activeWorkspaceId = "",
}: {
  lang: Language;
  signedIn?: boolean;
  authEmail?: string;
  workspaces?: WorkspaceInfo[];
  activeWorkspaceId?: string;
}) {
  const [tokens, setTokens] = useState<McpTokenMetadata[]>([]);
  const [name, setName] = useState("");
  const [scopeChoice, setScopeChoice] = useState(() => (activeWorkspaceId ? "current" : "all"));
  useEffect(() => {
    setScopeChoice(activeWorkspaceId ? "current" : "all");
  }, [activeWorkspaceId]);
  const [rawToken, setRawToken] = useState("");
  const [createdScope, setCreatedScope] = useState<{ scopeMode: McpTokenScopeMode; workspaceId?: string; workspaceTitle?: string }>({ scopeMode: "all" });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const api = window.plannerApi;
  const chatGpt = configuredChatGptMcp();
  const supported = Boolean(api.listMcpTokens && api.createMcpToken && api.revokeMcpToken);
  const zh = lang === "zh";

  const normalizedWorkspaces: WorkspaceInfo[] = workspaces.length > 0
    ? workspaces
    : [{ id: "", title: "", icon: "home", isDefault: true }];
  const currentWorkspace = normalizedWorkspaces.find((item) => (item.isDefault ? "" : item.id) === activeWorkspaceId) || normalizedWorkspaces[0];
  const currentWorkspaceTitle = workspaceDisplayTitle(currentWorkspace, lang);

  const scopeOptions: Array<{ value: string; label: string }> = [
    { value: "all", label: zh ? "全部空间" : "All workspaces" },
    { value: "current", label: zh ? `仅当前空间（${currentWorkspaceTitle}）` : `Current only (${currentWorkspaceTitle})` },
    ...normalizedWorkspaces
      .filter((item) => (item.isDefault ? "" : item.id) !== activeWorkspaceId)
      .map((item) => ({
        value: item.isDefault ? "default" : `ws:${item.id}`,
        label: zh ? `仅「${workspaceDisplayTitle(item, lang)}」` : `"${workspaceDisplayTitle(item, lang)}" only`,
      })),
  ];

  const resolveScopeSelection = (): { scopeMode: McpTokenScopeMode; workspaceId: string | null; workspaceTitle?: string } => {
    if (scopeChoice === "all") return { scopeMode: "all", workspaceId: null };
    if (scopeChoice === "default") {
      const def = normalizedWorkspaces.find((w) => w.isDefault || !w.id);
      return { scopeMode: "default", workspaceId: null, workspaceTitle: workspaceDisplayTitle(def, lang) };
    }
    if (scopeChoice === "current") {
      if (!activeWorkspaceId) {
        return { scopeMode: "default", workspaceId: null, workspaceTitle: currentWorkspaceTitle };
      }
      return { scopeMode: "workspace", workspaceId: activeWorkspaceId, workspaceTitle: currentWorkspaceTitle };
    }
    if (scopeChoice.startsWith("ws:")) {
      const id = scopeChoice.slice(3);
      const matched = normalizedWorkspaces.find((w) => w.id === id);
      return { scopeMode: "workspace", workspaceId: id, workspaceTitle: workspaceDisplayTitle(matched, lang) };
    }
    return { scopeMode: "all", workspaceId: null };
  };

  const refresh = useCallback(async () => {
    if (!api.listMcpTokens) { setLoading(false); return; }
    try {
      setError("");
      setTokens(await api.listMcpTokens());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => { if (supported) void refresh(); else setLoading(false); }, [refresh, supported]);

  const configToken = rawToken || "nvp_REPLACE_ME";
  const codexConfig = `[mcp_servers.navopath]\nurl = "${MCP_ENDPOINT}"\nhttp_headers = { Authorization = "Bearer ${configToken}" }`;
  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(zh ? "已复制" : "Copied");
      window.setTimeout(() => setNotice(""), 1800);
    } catch {
      setError(zh ? "复制失败，请手动选择文本。" : "Copy failed. Select the text manually.");
    }
  };
  const copyAgentSetupPrompt = async () => {
    if (!rawToken) return;
    const { buildNavoPathAgentSetupPrompt } = await import("../mcpAgentSetup");
    await copyText(buildNavoPathAgentSetupPrompt({
      endpoint: MCP_ENDPOINT,
      token: rawToken,
      language: lang,
      scopeMode: createdScope.scopeMode,
      workspaceId: createdScope.workspaceId,
      workspaceTitle: createdScope.workspaceTitle,
    }));
  };
  const createToken = async (event: FormEvent) => {
    event.preventDefault();
    if (!api.createMcpToken) return;
    setBusy(true);
    setError("");
    setNotice("");
    const scope = resolveScopeSelection();
    try {
      const created = await api.createMcpToken(name.trim() || "MCP client", {
        scopeMode: scope.scopeMode,
        workspaceId: scope.workspaceId,
      });
      setRawToken(created.token);
      setCreatedScope({
        scopeMode: scope.scopeMode,
        workspaceId: scope.workspaceId || undefined,
        workspaceTitle: scope.workspaceTitle,
      });
      setName("");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  const revokeToken = async (id: string) => {
    if (!api.revokeMcpToken) return;
    setBusy(true);
    setError("");
    try {
      await api.revokeMcpToken(id);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="df-mcp-settings">
      {signedIn && (authEmail || currentWorkspaceTitle) && (
        <div className="df-mcp-identity" role="status">
          <span className="df-mcp-identity-icon" aria-hidden="true">
            <WorkspaceIcon icon={currentWorkspace?.icon} isDefault={currentWorkspace?.isDefault} size={14} />
          </span>
          <span>
            {authEmail ? <strong>{authEmail}</strong> : null}
            {authEmail ? " · " : null}
            <span>{zh ? `当前空间：${currentWorkspaceTitle}` : `Active workspace: ${currentWorkspaceTitle}`}</span>
          </span>
        </div>
      )}
      {chatGpt && <Suspense fallback={null}><ChatGptMcpConnection lang={lang} {...chatGpt} actions={api.chatGptMcp} signedIn={signedIn} /></Suspense>}
      <header className="df-mcp-overview">
        <div>
          <strong>{chatGpt ? (zh ? "其他 MCP 客户端" : "Other MCP clients") : (zh ? "连接你的 Agent" : "Connect your agent")}</strong>
          <p>{supported
            ? (zh ? "创建专用访问令牌并选择可访问的工作空间范围，再复制带入 Skill 和连接信息的提示词。" : "Create a dedicated token, choose its workspace scope, then copy a prompt with the Skill and connection details included.")
            : (zh ? "登录云端账户后可管理 MCP 令牌。" : "Sign in to a cloud account to manage MCP tokens.")}</p>
        </div>
        {!chatGpt && <a className="df-mcp-guide-link" href="/plugin-guide#mcp">{zh ? "配置教程 ↗" : "Setup guide ↗"}</a>}
      </header>

      {supported && <ol className="df-mcp-steps">
        <li>
          <span className="df-mcp-step-number" aria-hidden="true">01</span>
          <div className="df-mcp-step-body">
            <strong>{zh ? "生成专用令牌" : "Generate a dedicated token"}</strong>
            <p>{zh ? "原始令牌只显示一次。建议按 Agent 命名，并按最小权限选择空间范围。" : "The raw token is shown once. Name it after the agent and grant only the workspace scope it needs."}</p>
            <form className="df-mcp-create-row" onSubmit={(event) => void createToken(event)}>
              <label className="df-mcp-field-label" htmlFor="mcp-token-name">{zh ? "令牌名称" : "Token name"}</label>
              <Input id="mcp-token-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={zh ? "例如：Claude Code" : "e.g. Claude Code"} autoComplete="off" />
              <Button variant="primary" type="submit" disabled={busy}>{busy ? (zh ? "生成中…" : "Generating…") : (zh ? "生成令牌" : "Generate token")}</Button>
              <div className="df-mcp-scope-row">
                <label className="df-mcp-field-label" htmlFor="mcp-token-scope">{zh ? "空间范围" : "Workspace scope"}</label>
                <SettingSelect id="mcp-token-scope" value={scopeChoice} onChange={setScopeChoice} options={scopeOptions} ariaLabel={zh ? "令牌空间范围" : "Token workspace scope"} />
              </div>
            </form>
            {error && <p className="df-mcp-status error" role="alert">{error}</p>}
            {notice && <p className="df-mcp-status" role="status">{notice}</p>}
            {rawToken && <div className="df-mcp-token">
              <small>{zh ? "请立即保存；离开此页面后无法再次查看。" : "Save this now; it cannot be viewed again after you leave this page."}</small>
              <code>{rawToken}</code>
              <Button onClick={() => void copyText(rawToken)}>{zh ? "复制令牌" : "Copy token"}</Button>
            </div>}
          </div>
        </li>
        <li>
          <span className="df-mcp-step-number" aria-hidden="true">02</span>
          <div className="df-mcp-step-body">
            <div className="df-mcp-step-action">
              <strong>{zh ? "安装日程 Skill" : "Install the schedule Skill"}</strong>
              <Button variant="primary" disabled={!rawToken} onClick={() => void copyAgentSetupPrompt()}>{zh ? "复制给 Agent" : "Copy for agent"}</Button>
            </div>
            <p>{rawToken
              ? (zh ? "提示词已带入端点、令牌与空间范围说明。只粘贴到你信任的 Agent。" : "The prompt includes the endpoint, token, and workspace scope. Paste it only into an agent you trust.")
              : (zh ? "生成令牌后，这里会提供可直接交给 Agent 的完整安装与连接提示词。" : "After generating a token, this provides a complete installation and connection prompt for your agent.")}</p>
          </div>
        </li>
      </ol>}

      <SettingDisclosure title={<><span>{zh ? "手动客户端配置" : "Manual client configuration"}</span>{" "}
          <small>{zh ? "端点、请求头与可复制配置" : "Endpoint, authorization header, and copyable config"}</small></>}>
        <div className="df-mcp-docs">
          <div className="df-mcp-doc-head"><span>{zh ? "服务地址" : "Server endpoint"}</span><Button variant="ghost" onClick={() => void copyText(MCP_ENDPOINT)}>{zh ? "复制" : "Copy"}</Button></div>
          <code>{MCP_ENDPOINT}</code>
          {MCP_ENDPOINT.startsWith("https://connect.navopath.com/") && <p>{zh ? "支持 OAuth 2.1（含动态客户端注册，授权当前账号下全部工作空间）与设备令牌连接（可锁定单空间或全部空间）。" : "Supports OAuth 2.1 (dynamic client registration across all workspaces in the account) and device tokens (all workspaces or locked to a single workspace)."}</p>}
          <div className="df-mcp-doc-head"><span>{zh ? "客户端配置" : "Client configuration"}</span><Button variant="ghost" onClick={() => void copyText(codexConfig)}>{zh ? "复制配置" : "Copy config"}</Button></div>
          <pre>{codexConfig}</pre>
          <small>{zh ? "连接方式：Streamable HTTP。令牌通过 Authorization: Bearer 请求头发送；Agent 可调用 list_workspaces 获取空间 ID。" : "Transport: Streamable HTTP. Send the token in the Authorization: Bearer header; agents can call list_workspaces to discover workspace IDs."}</small>
        </div>
      </SettingDisclosure>

      {supported && <section className="df-mcp-active" aria-labelledby="mcp-active-title">
        <div className="df-mcp-section-head">
          <strong id="mcp-active-title">{zh ? "有效令牌" : "Active tokens"}</strong>
          {!loading && <span>{tokens.length}</span>}
        </div>
        {loading && <p className="df-mcp-status">{zh ? "正在读取令牌…" : "Loading tokens…"}</p>}
        {!loading && tokens.length === 0 && !error && <EmptyState compact announce title={zh ? "还没有有效令牌" : "No active tokens yet"}>
          <Button onClick={() => document.getElementById("mcp-token-name")?.focus()}>{zh ? "设置令牌名称" : "Name a token"}</Button>
        </EmptyState>}
        {tokens.map((token) => <div className="df-mcp-token-row" key={token.id}>
          <span>
            <strong>{token.name} <span className="df-mcp-scope-badge">{scopeBadgeLabel(token, lang, normalizedWorkspaces)}</span></strong>
            <small>{token.tokenPrefix}… · {new Date(token.createdAt).toLocaleDateString()}</small>
          </span>
          <Button variant="danger" disabled={busy} onClick={() => void revokeToken(token.id)}>{zh ? "撤销" : "Revoke"}</Button>
        </div>)}
      </section>}
    </section>
  );
}
