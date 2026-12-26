import { useState } from "react";
import { normalizeSplit, splitSummary, type SplitProposal, type SplitRequest, type SplitRow } from "../../shared/taskSplit";
import { Button, UndoButton } from "./UiPrimitives";

export type ReviewContext = {
  owner: string;
  workspaceId: string;
  submit: (request: SplitRequest) => Promise<{ changeSetId?: string; undone?: boolean }>;
};

export default function SplitReview({ workspaceId, taskId, zh, submit }: ReviewContext & { taskId: string; zh: boolean }) {
  const [input, setInput] = useState("");
  const [proposal, setProposal] = useState<SplitProposal>();
  const [receipt, setReceipt] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const rows = proposal?.subtasks || [];
  const { count, minutes, depths, included } = splitSummary(rows);
  const valid = count > 0 && rows.every(row => row.title.trim() && Number.isInteger(row.estimateMinutes)
    && row.estimateMinutes! >= 1 && row.estimateMinutes! <= 720);

  function preview() {
    try {
      const raw = JSON.parse(input);
      if (raw.workspaceId !== workspaceId || raw.taskId !== taskId || !Number.isSafeInteger(raw.expected_revision)
        || raw.expected_revision < 0 || typeof raw.idempotency_key !== "string" || !/^[A-Za-z0-9._:-]{8,240}$/.test(raw.idempotency_key)) throw new Error();
      setProposal({ workspaceId, taskId, expected_revision: raw.expected_revision,
        idempotency_key: raw.idempotency_key, subtasks: normalizeSplit(raw.subtasks) });
      setMessage("");
    } catch {
      setMessage(zh ? "请检查提案格式、工作空间和任务。" : "Check the proposal format, workspace and task.");
    }
  }

  function edit(index: number, patch: Partial<SplitRow>) {
    if (proposal) setProposal({ ...proposal, subtasks: rows.map((row, i) => i === index ? { ...row, ...patch } : row) });
  }

  // Move the entire branch before its previous sibling, then remap all references.
  function moveUp(index: number) {
    if (!proposal) return;
    const previous = rows.slice(0, index).map(row => row.parentIndex).lastIndexOf(rows[index].parentIndex);
    if (previous < 0) return;
    const branch = new Set([index]);
    rows.forEach((row, i) => {
      if (row.parentIndex !== undefined && branch.has(row.parentIndex)) branch.add(i);
    });
    const order = rows.map((_, i) => i).filter(i => !branch.has(i));
    order.splice(previous, 0, ...branch);
    setProposal({ ...proposal, subtasks: order.map(i => {
      const row = rows[i];
      return { ...row, parentIndex: row.parentIndex === undefined ? undefined : order.indexOf(row.parentIndex) };
    }) });
  }

  async function apply() {
    if (!proposal || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await submit(receipt ? { workspaceId, changeSetId: receipt } : proposal);
      if (receipt && result.undone) {
        setReceipt("");
        setProposal(undefined);
        setInput("");
        setMessage(zh ? "已撤销拆分" : "Split undone");
      } else if (result.changeSetId) {
        setReceipt(result.changeSetId);
        setMessage(zh ? "已添加子任务" : "Subtasks added");
      } else throw new Error();
    } catch (error) {
      setMessage(error instanceof Error && error.message === "PROFILE_REVISION_CONFLICT"
        ? (zh ? "工作空间已更新，请重新获取提案。" : "Workspace changed. Get a new preview.")
        : (zh ? "操作失败。请检查同步状态和撤销期限。" : "Check sync status and the undo window."));
    } finally {
      setBusy(false);
    }
  }

  return <details className="df-split-review">
    <summary>{zh ? "审核外部 Agent 拆分提案" : "Review external agent split"}</summary>
    {!proposal ? <>
      <textarea aria-label={zh ? "拆分提案" : "Split proposal"} value={input} maxLength={150000}
        placeholder={zh ? "粘贴 MCP 预览中的 proposals[0] JSON" : "Paste proposals[0] JSON from MCP preview"}
        onChange={event => setInput(event.target.value)} />
      <Button variant="text" disabled={!input.trim()} onClick={preview}>{zh ? "预览" : "Preview"}</Button>
    </> : receipt ? <UndoButton disabled={busy} onClick={apply}>{zh ? "撤销拆分" : "Undo split"}</UndoButton> : <>
      <p aria-live="polite">{zh ? `新增 ${count} 项 · 合计 ${minutes} 分钟 · 保留执行记录，不安排时段`
        : `Add ${count} · ${minutes} min total · Keep execution history, no scheduling`}</p>
      {rows.map((row, i) => {
        const blocked = row.parentIndex !== undefined && !included[row.parentIndex];
        return <fieldset key={i} disabled={busy || blocked} style={{ marginInlineStart: Math.min(5, depths[i]) * 10 }}>
          <label><input type="checkbox" checked={included[i]} onChange={event => edit(i, { selected: event.target.checked })} />#{i + 1}</label>
          <input aria-label={zh ? "标题" : "Title"} maxLength={240} value={row.title} onChange={event => edit(i, { title: event.target.value })} />
          <input aria-label={zh ? "估时（分钟）" : "Minutes"} type="number" min={1} max={720} value={row.estimateMinutes || ""}
            onChange={event => edit(i, { estimateMinutes: Number(event.target.value) })} />
          <select aria-label={zh ? "上级" : "Parent"} value={row.parentIndex ?? ""}
            onChange={event => edit(i, { parentIndex: event.target.value === "" ? undefined : Number(event.target.value) })}>
            <option value="">{zh ? "根" : "Root"}</option>
            {rows.slice(0, i).map((_, j) => <option key={j} value={j}>#{j + 1}</option>)}
          </select>
          <input aria-label={zh ? "备注" : "Notes"} placeholder={zh ? "备注" : "Notes"} maxLength={2000}
            value={row.notes} onChange={event => edit(i, { notes: event.target.value })} />
          {rows.slice(0, i).some(other => other.parentIndex === row.parentIndex) &&
            <Button variant="text" onClick={() => moveUp(i)}>{zh ? "上移" : "Move up"}</Button>}
        </fieldset>;
      })}
      <Button disabled={busy || !valid} onClick={apply}>{zh ? "添加所选项" : "Add selected"}</Button>
      <Button variant="text" disabled={busy} onClick={() => { setProposal(undefined); setMessage(""); }}>{zh ? "返回" : "Back"}</Button>
    </>}
    {message && <p role="status">{message}</p>}
  </details>;
}
