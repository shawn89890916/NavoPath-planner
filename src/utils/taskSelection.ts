export type Scope = "candidates" | "timeline" | "planning" | "month" | "subtasks";
export const emptySelection = {
  selectedTaskIds: new Set<string>(),
  anchorTaskId: null as string | null,
  selectionScope: null as Scope | null,
};
export type Selection = typeof emptySelection;

export function selectTask(previous: Selection, scope: Scope, id: string, orderedIds: string[], range: boolean) {
  const ids = [...new Set(orderedIds.filter(Boolean))];
  if (!ids.includes(id)) return previous;
  const state = previous.selectionScope === scope ? previous : emptySelection;
  const a = ids.indexOf(state.anchorTaskId ?? ""),
    b = ids.indexOf(id);
  const selectedTaskIds = new Set(
    range
      ? a < 0
        ? [id]
        : ids.slice(Math.min(a, b), Math.max(a, b) + 1)
      : ids.filter((key) => state.selectedTaskIds.has(key)),
  );
  if (!range && !selectedTaskIds.delete(id)) selectedTaskIds.add(id);
  return { selectedTaskIds, anchorTaskId: range && a >= 0 ? state.anchorTaskId : id, selectionScope: scope };
}

export function contextSelection(state: Selection, scope: Scope, id: string) {
  return state.selectionScope === scope && state.selectedTaskIds.has(id) ? state : emptySelection;
}

export function nativeMenu(target: EventTarget | null) {
  return Boolean(
    (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) ||
      window.getSelection()?.toString().trim(),
  );
}
