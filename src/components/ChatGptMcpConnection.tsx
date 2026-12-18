import { useEffect, useId, useRef, useState } from "react";
import type { ChatGptMcpActions, ChatGptMcpConnectionStatus } from "../mcpChatGptConnection";
import type { Language } from "../types";
import { SettingDisclosure } from "./SettingsControls";
import { Button } from "./UiPrimitives";
import "./ChatGptMcpConnection.css";

type Status = ChatGptMcpConnectionStatus | "loading" | "failed" | "manage-in-browser";

export default function ChatGptMcpConnection({ lang, resourceUrl, managementUrl, actions, signedIn }: {
  lang: Language; resourceUrl: string; managementUrl: string; actions?: ChatGptMcpActions; signedIn: boolean;
}) {
  const zh = lang === "zh";
  const id = useId();
  const [result, setResult] = useState<{ source: ChatGptMcpActions; status: Status }>();
  const [refresh, setRefresh] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const revokeRef = useRef<AbortController>(null);
  const addressRef = useRef<HTMLElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const disconnectRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);
  const status = actions
    ? (signedIn ? (result?.source === actions ? result.status : "loading") : "signed-out")
    : (window.location.origin === new URL(managementUrl).origin ? (signedIn ? "unavailable" : "signed-out") : "manage-in-browser");

  useEffect(() => {
    setConfirm(false);
    setBusy(false);
    setNotice("");
  }, [actions, signedIn]);

  useEffect(() => {
    if (!actions || !signedIn) return;
    const controller = new AbortController();
    void actions.status(controller.signal)
      .then((value) => { if (!controller.signal.aborted) setResult({ source: actions, status: value }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ source: actions, status: "failed" }); });
    return () => {
      controller.abort();
      revokeRef.current?.abort();
      revokeRef.current = null;
    };
  }, [actions, signedIn, refresh]);

  useEffect(() => {
    if (confirm) cancelRef.current?.focus();
  }, [confirm]);

  const cancel = () => {
    setConfirm(false);
    requestAnimationFrame(() => disconnectRef.current?.focus());
  };
  const verifyAgain = () => {
    setResult(undefined);
    setNotice("");
    setRefresh((attempt) => attempt + 1);
  };
  const disconnect = async () => {
    if (!actions || busy || revokeRef.current || status !== "authorized") return;
    const controller = new AbortController();
    revokeRef.current = controller;
    setBusy(true);
    setNotice("");
    try {
      const next = await actions.disconnect(controller.signal);
      if (controller.signal.aborted) return;
      setResult({ source: actions, status: next });
      setNotice(next === "not-authorized" ? (zh ? "已断开 ChatGPT" : "ChatGPT disconnected")
        : (zh ? "未能确认已断开，请刷新状态。" : "Could not confirm disconnection. Refresh the status."));
    } catch {
      if (!controller.signal.aborted) setNotice(zh ? "无法断开，请重试。" : "Could not disconnect. Try again.");
    } finally {
      if (!controller.signal.aborted) {
        revokeRef.current = null;
        setBusy(false);
        setConfirm(false);
        requestAnimationFrame(() => statusRef.current?.focus());
      }
    }
  };
  const selectAddress = () => {
    const selection = window.getSelection();
    if (!selection || !addressRef.current) return;
    selection.selectAllChildren(addressRef.current);
  };
  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(resourceUrl);
      setNotice(zh ? "已复制地址" : "Address copied");
    } catch {
      addressRef.current?.focus();
      selectAddress();
      setNotice(zh ? "请手动复制已选中的地址。" : "Copy the selected address manually.");
    }
  };
  const label = {
    "manage-in-browser": zh ? "在浏览器查看授权" : "Check authorization in your browser",
    "signed-out": zh ? "登录 NavoPath 后查看授权" : "Sign in to NavoPath to check authorization",
    loading: zh ? "正在检查授权…" : "Checking authorization…",
    unavailable: zh ? "此账户暂不可用" : "Unavailable for this account",
    failed: zh ? "暂时无法检查授权" : "Could not check authorization",
    "not-authorized": zh ? "未授权" : "Not authorized",
    authorized: zh ? "已授权" : "Authorized",
  }[status];
  const canSetup = status === "not-authorized" || status === "authorized" || status === "manage-in-browser" || status === "signed-out";

  return <section className="df-chatgpt-mcp" aria-labelledby={id}>
    <div className="df-chatgpt-mcp-head">
      <h3 id={id}>{zh ? "ChatGPT 连接" : "ChatGPT connection"}</h3>
      <span ref={statusRef} tabIndex={-1} role="status" data-authorized={status === "authorized" || undefined}>{label}</span>
    </div>
    <p>{zh ? "授权后，ChatGPT 可查看你的任务和日程、新建和编辑任务、调整安排，但不能删除。" : "After authorization, ChatGPT can view your tasks and schedule, create or edit tasks, and reschedule them. It cannot delete them."}</p>
    {canSetup && <div className="df-chatgpt-mcp-endpoint">
      <span id={`${id}-address`}>{zh ? "ChatGPT MCP 地址" : "ChatGPT MCP address"}</span>
      <div>
        <code ref={addressRef} aria-labelledby={`${id}-address`} dir="ltr" tabIndex={0} onFocus={selectAddress}>{resourceUrl}</code>
        <Button variant="primary" onClick={() => void copyUrl()}>{zh ? "复制地址" : "Copy address"}</Button>
      </div>
    </div>}
    {canSetup && <p>{zh ? "在 ChatGPT 的「插件 → ＋」添加此地址，选择 OAuth。" : "In ChatGPT, add this address under Plugins → + and choose OAuth."}</p>}
    <div className="df-chatgpt-mcp-actions">
      {canSetup && <a className="ui-button ui-button--secondary" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer"
        onClick={() => void copyUrl()}>{zh ? "复制并打开 ChatGPT ↗" : "Copy and open ChatGPT ↗"}</a>}
      {status === "manage-in-browser" || status === "signed-out" ? (
        <a className="ui-button ui-button--secondary" href={managementUrl} target="_blank" rel="noopener noreferrer">{zh ? "管理授权 ↗" : "Manage authorization ↗"}</a>
      ) : null}
      {actions && signedIn && status !== "loading" && !confirm && <Button variant="ghost" onClick={verifyAgain}>{zh ? "刷新状态" : "Refresh status"}</Button>}
      {status === "authorized" && !confirm && <Button variant="ghost" ref={disconnectRef} onClick={() => { setNotice(""); setConfirm(true); }}>{zh ? "断开 ChatGPT" : "Disconnect ChatGPT"}</Button>}
    </div>
    {confirm && status === "authorized" && <div className="df-chatgpt-mcp-confirm" role="group" aria-label={zh ? "确认断开 ChatGPT" : "Confirm ChatGPT disconnection"}
      onKeyDown={(event) => { if (event.key === "Escape" && !busy) { event.stopPropagation(); cancel(); } }}>
      <p>{zh ? "断开后，ChatGPT 需重新授权才能连接。" : "ChatGPT will need to authorize again."}</p>
      <div className="df-chatgpt-mcp-actions">
        <Button ref={cancelRef} disabled={busy} onClick={cancel}>{zh ? "取消" : "Cancel"}</Button>
        <Button variant="danger" pending={busy} onClick={() => void disconnect()}>{zh ? "确认断开" : "Disconnect"}</Button>
      </div>
    </div>}
    {notice && <p role="status">{notice}</p>}
    {canSetup && <SettingDisclosure title={zh ? "在 ChatGPT 中设置" : "Set up in ChatGPT"}>
      <ol className="df-chatgpt-mcp-steps">
        <li>{zh ? "在 ChatGPT 网页版打开「插件 → ＋ → 添加自定义 MCP 服务器」。旧界面在「设置 → 应用 → 创建」。" : "On ChatGPT web, open Plugins → + → Add custom MCP server. In the legacy interface, use Settings → Apps → Create."}</li>
        <li>{zh ? "名称填 NavoPath，粘贴上面的地址。选 OAuth；若要求注册方式，选客户端 ID 元数据文档（CIMD）。" : "Name it NavoPath and paste the address above. Choose OAuth, then Client ID Metadata Document (CIMD) if asked."}</li>
        <li>{zh ? "按提示登录 NavoPath 并授权，再在 ChatGPT 运行 check_connection 验证连接。" : "Sign in to NavoPath and authorize when prompted. Verify the connection by running check_connection in ChatGPT."}</li>
      </ol>
      <p className="df-chatgpt-mcp-eligibility">{zh ? "需新版 NavoPath 云端账号，且 ChatGPT 支持自定义 MCP。" : "Requires a current NavoPath cloud account and access to custom MCP in ChatGPT."}</p>
    </SettingDisclosure>}
  </section>;
}
