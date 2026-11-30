import type { Language, PlannerData } from "../types";
import type { AnalyticsOperationLink } from "../metrics/activityEvents";
import type { TaskOperation } from "../components/TaskOperationHistory";
import { captureTaskUndo } from "./taskUndo";
import { updateSavedTaskOperations } from "./taskOperationHistory";
import { uid } from "./ids";
import { t } from "../i18n";
import { recordExternalActivity, type ExternalCounterActivity } from "./externalActivity";

export interface ExternalActivityHistoryHost {
  getWorkspaceKey(): string;
  getData(): PlannerData | null;
  isCurrent(): boolean;
  workspaceNow(): Date;
  saveData(data: PlannerData, source?: "plugin", operationId?: string, link?: AnalyticsOperationLink): Promise<unknown>;
  setTaskOperations(entries: TaskOperation[]): void;
  showUndoToast(message: string, actionLabel: string, onUndo: () => void): void;
  undoTaskOperation(operation: TaskOperation): void;
  lang: Language;
}

/** Commits through the normal workspace mutation and Activity History undo path. */
export async function commitExternalCounter(
  input: ExternalCounterActivity,
  title: string | undefined,
  host: ExternalActivityHistoryHost,
): Promise<"recorded" | "duplicate" | "conflict" | "invalid"> {
  const scope = host.getWorkspaceKey();
  const latest = host.getData();
  const active = () => host.isCurrent() && scope === host.getWorkspaceKey();
  if (!latest || !active()) throw new Error("Workspace changed");
  const now = host.workspaceNow().toISOString();
  const stamp = Date.parse(now);
  const activityTitle = title ?? latest.tasks.find(task => task.id === input.taskId)?.title ?? "";
  const result = recordExternalActivity(latest, input, now);
  if (result.status === "invalid" || result.status === "conflict") return result.status;
  const entry = "entry" in result ? result.entry : undefined;
  if (!entry) return "duplicate";

  let previous: TaskOperation | undefined;
  let operation: TaskOperation | undefined;
  const saved = await updateSavedTaskOperations(scope, operations => {
    if (!active() || host.getData() !== latest) throw new Error("Workspace changed");
    previous = operations.find(item => item.externalActivity?.id === entry.id);
    if (previous?.undone) return operations;
    operation = previous
      ? { ...previous, externalActivity: entry, titles: [activityTitle] }
      : { id: uid("operation"), workspaceKey: scope, at: now, kind: "reading", titles: [activityTitle],
          undo: captureTaskUndo(latest, result.data), externalActivity: entry };
    return [operation, ...operations.filter(item => item.id !== operation!.id)];
  }, stamp);
  if (!operation) return "duplicate";
  const committed = operation;
  try {
    if (result.status === "recorded") {
      if (!active() || host.getData() !== latest) throw new Error("Workspace changed");
      await host.saveData(result.data, "plugin", previous ? undefined : committed.id, { coreOperationId: committed.id });
    }
  } catch (error) {
    await updateSavedTaskOperations(scope, operations => operations.flatMap(item =>
      item.id === committed.id && item.externalActivity?.updatedAt === entry.updatedAt && !item.undone
        ? previous ? [previous] : []
        : [item],
    ), stamp);
    throw error;
  }
  if (active()) {
    host.setTaskOperations(saved);
    if (!previous) host.showUndoToast(host.lang === "zh" ? "已记录微信读书阅读时间" : "WeRead reading time recorded",
      t(host.lang, "toast.undo"), () => host.undoTaskOperation(committed));
  }
  return result.status;
}
