import type { FormState } from "../main";
import type { Task } from "../types";

/** Only apply fields the user changed in this drawer. Other controls can save
 * independently while the drawer is open. */
export function taskFormChanges(initial: FormState, form: FormState, task?: Task): Partial<Task> | undefined {
  const patch: Partial<Task> = {};
  if (form.title !== initial.title && form.title.trim()) patch.title = form.title.trim();
  if (form.dueDate !== initial.dueDate) {
    patch.dueDate = form.dueDate || undefined;
    patch.dueDateSource = form.dueDate ? "manual" : undefined;
  }
  if (form.category !== initial.category) patch.category = form.category;
  if (form.priority !== initial.priority) patch.priority = form.priority;
  if (form.projectId !== initial.projectId) patch.projectId = form.projectId || undefined;
  if (form.estimatedHours !== initial.estimatedHours) patch.estimatedHours = Math.max(form.estimatedHours || 0.25, 0.25);
  if (form.importance !== initial.importance) patch.importance = form.importance;
  if (form.urgency !== initial.urgency) patch.urgency = form.urgency;
  if (form.details !== initial.details) patch.notes = form.details;
  if (!task) return patch;
  const changes = Object.fromEntries(Object.entries(patch).filter(([key, value]) => task[key as keyof Task] !== value));
  return Object.keys(changes).length ? changes : undefined;
}
