import { useSyncExternalStore } from "react";
import { reorder } from "./workspaceCustomizeModel";
import type { ReorderInsertion } from "../usePointerReorder";

// Only the three workspace surfaces subscribe. The checklist keeps its original
// geometry until pointerup, so crossing a midpoint cannot move the hit target.
type Preview = { source: string; target: NonNullable<ReorderInsertion> };
let preview: Preview | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const current = () => preview;

export function previewOrder(next?: Preview) {
  preview = next;
  listeners.forEach(listener => listener());
}

export function insertionIndex(order: readonly string[], source: string, target: Preview["target"]) {
  const from = order.indexOf(source);
  const index = target.id === "end" ? order.length : order.indexOf(target.id) + Number(target.position === "after");
  return index - Number(from >= 0 && from < index);
}

export function useOrderPreview<T extends string>(order: T[]) {
  const next = useSyncExternalStore(subscribe, current, current);
  if (!next || !order.includes(next.source as T) || !order.includes(next.target.id as T)) return order;
  return reorder(order, order.indexOf(next.source as T), insertionIndex(order, next.source, next.target));
}
