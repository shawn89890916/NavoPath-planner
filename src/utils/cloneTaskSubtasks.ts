import type { Subtask } from "../types";
import { uid } from "./ids";

/** Copy the checklist without linking the new task to existing independent tasks. */
export function cloneTaskSubtasks(items?: Subtask[]): Subtask[] | undefined {
  return items?.map(item => ({
    ...item,
    id: uid("subtask"),
    treeTaskSnapshot: undefined,
    plannedTaskId: undefined,
    subtasks: cloneTaskSubtasks(item.subtasks),
  }));
}
