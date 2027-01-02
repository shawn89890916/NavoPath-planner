import { cloneElement, isValidElement, type ReactNode } from "react";

export function renderHighlightedTitle(title: string, query: string, snippet = true) {
  const trimmed = query.trim();
  if (!trimmed) return title;
  const idx = title.toLowerCase().indexOf(trimmed.toLowerCase());
  if (idx < 0) return title;
  // Center the visible snippet around late matches in long titles so match tokens are never hidden by ellipsis.
  const startOffset = snippet && idx > 28 ? Math.max(0, idx - 16) : 0;
  const prefix = startOffset > 0 ? "…" : "";
  const visible = title.slice(startOffset);
  const localIdx = idx - startOffset;
  return (
    <>
      {prefix}
      {visible.slice(0, localIdx)}
      <mark className="df-command-mark">{visible.slice(localIdx, localIdx + trimmed.length)}</mark>
      {visible.slice(localIdx + trimmed.length)}
    </>
  );
}

export function containsSearchMatch(node: ReactNode, query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed || node == null || typeof node === "boolean") return false;
  if (typeof node === "string" || typeof node === "number") return String(node).toLowerCase().includes(trimmed);
  if (Array.isArray(node)) return node.some((child) => containsSearchMatch(child, trimmed));
  if (isValidElement<{ children?: ReactNode }>(node)) return containsSearchMatch(node.props.children, trimmed);
  return false;
}

export function highlightTextInNode(node: ReactNode, query: string): ReactNode {
  const trimmed = query.trim();
  if (!trimmed || node == null || typeof node === "boolean") return node;
  if (typeof node === "string") return renderHighlightedTitle(node, trimmed, false);
  if (Array.isArray(node)) return node.map((child) => highlightTextInNode(child, trimmed));
  if (isValidElement<{ children?: ReactNode }>(node) && node.props.children !== undefined) {
    return cloneElement(node, undefined, highlightTextInNode(node.props.children, trimmed));
  }
  return node;
}
