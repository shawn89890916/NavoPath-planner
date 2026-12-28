import type { NullablePriority } from "../types";
import { intents, type Intent } from "./dailyIntent";

export type KbdTaskScope = "candidate" | "timeline";

export type KbdTaskTarget = {
  scope: KbdTaskScope;
  taskId: string;
  element: HTMLElement;
};

export type KbdSelectionInfo = {
  scope: KbdTaskScope;
  taskId: string;
  title: string;
  scheduled: boolean;
};

function isVisibleElement(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (el.closest('[aria-hidden="true"], [inert], [hidden]')) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function listVisiblePaneItems(scope: KbdTaskScope): KbdTaskTarget[] {
  if (typeof document === "undefined") return [];
  if (scope === "candidate") {
    const list = document.querySelector<HTMLElement>(".df-candidate-list");
    if (!list || !isVisibleElement(list)) return [];
    const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-candidate-task-id]"));
    return rows.flatMap((row) => {
      const taskId = row.dataset.candidateTaskId;
      if (!taskId || !isVisibleElement(row)) return [];
      const focusEl = row.querySelector<HTMLElement>("article[tabindex]") || row;
      return [{ scope: "candidate" as const, taskId, element: focusEl }];
    });
  }
  const timeline = document.getElementById("df-execute-timeline");
  if (!timeline || !isVisibleElement(timeline)) return [];
  const blocks = Array.from(
    timeline.querySelectorAll<HTMLElement>('.df-time-block[data-task-id]:not([data-preview="true"]):not([data-kind="event"])'),
  ).filter(isVisibleElement);
  blocks.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return ra.top - rb.top || ra.left - rb.left;
  });
  return blocks.flatMap((block) => {
    const taskId = block.dataset.taskId;
    return taskId ? [{ scope: "timeline" as const, taskId, element: block }] : [];
  });
}

export function resolveFocusedTaskTarget(activeEl: Element | null): KbdTaskTarget | null {
  if (!activeEl || !(activeEl instanceof HTMLElement)) return null;
  const candidateRow = activeEl.closest<HTMLElement>("[data-candidate-task-id]");
  if (candidateRow?.dataset.candidateTaskId) {
    const focusEl = candidateRow.querySelector<HTMLElement>("article[tabindex]") || candidateRow;
    return { scope: "candidate", taskId: candidateRow.dataset.candidateTaskId, element: focusEl };
  }
  const timeBlock = activeEl.closest<HTMLElement>('.df-time-block[data-task-id]:not([data-preview="true"]):not([data-kind="event"])');
  if (timeBlock?.dataset.taskId) {
    return { scope: "timeline", taskId: timeBlock.dataset.taskId, element: timeBlock };
  }
  return null;
}

export function focusPaneTarget(target: KbdTaskTarget | null): KbdTaskTarget | null {
  if (!target) return null;
  target.element.scrollIntoView?.({ block: "nearest" });
  target.element.focus?.({ preventScroll: true });
  return target;
}

export function stepPaneFocus(current: KbdTaskTarget | null, delta: -1 | 1): KbdTaskTarget | null {
  const scope: KbdTaskScope = current?.scope ?? "candidate";
  let items = listVisiblePaneItems(scope);
  if (!items.length && !current) {
    items = listVisiblePaneItems(scope === "candidate" ? "timeline" : "candidate");
  }
  if (!items.length) return null;
  if (!current) {
    return focusPaneTarget(delta > 0 ? items[0] : items[items.length - 1]);
  }
  const idx = items.findIndex((item) => item.taskId === current.taskId);
  if (idx < 0) {
    return focusPaneTarget(delta > 0 ? items[0] : items[items.length - 1]);
  }
  const nextIdx = (idx + delta + items.length) % items.length;
  return focusPaneTarget(items[nextIdx]);
}

export function switchPaneFocus(current: KbdTaskTarget | null, targetScope: KbdTaskScope): KbdTaskTarget | null {
  const items = listVisiblePaneItems(targetScope);
  if (!items.length) return null;
  if (!current) return focusPaneTarget(items[0]);
  const currentRect = current.element.getBoundingClientRect();
  const currentCenterY = currentRect.top + currentRect.height / 2;
  let best = items[0];
  let bestDist = Infinity;
  for (const item of items) {
    const r = item.element.getBoundingClientRect();
    const dist = Math.abs(r.top + r.height / 2 - currentCenterY);
    if (dist < bestDist) {
      bestDist = dist;
      best = item;
    }
  }
  return focusPaneTarget(best);
}

const PRIORITY_CYCLE: NullablePriority[] = [null, "low", "medium", "high"];

export function cyclePriority(current: NullablePriority | undefined): NullablePriority {
  const normalized: NullablePriority = current ?? null;
  const idx = PRIORITY_CYCLE.indexOf(normalized);
  return PRIORITY_CYCLE[(idx + 1) % PRIORITY_CYCLE.length];
}

export function cyclePlannedIntent(current: Intent): Intent {
  const idx = intents.indexOf(current);
  return intents[(idx + 1) % intents.length];
}
