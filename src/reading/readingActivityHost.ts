import type { Language, PlannerData, Task } from "../types";
import type { ReadingSession } from "./wereadActivity";
import type { ReadingLibrary } from "./model";
import type { TaskOperation } from "../components/TaskOperationHistory";
import { t } from "../i18n";
import { undoExternalActivity } from "../utils/externalActivity";
import { commitExternalCounter, type ExternalActivityHistoryHost } from "../utils/externalActivityHistory";
import { prepareReadingTask } from "./model";

export interface ReadingTaskHost {
  getWorkspaceKey(): string;
  getData(): PlannerData | null;
  mutateReading(update: (library: ReadingLibrary) => ReadingLibrary): Promise<ReadingLibrary>;
  readingEnabled: boolean;
  isReadingActive(): boolean;
  saveNewTask(data: PlannerData, task: Task, notify: boolean): Promise<unknown>;
  uid(prefix: string): string;
  today: string;
  workspaceNow(): Date;
  lang: Language;
}
export async function ensureReadingTask(bookId: string, notify: boolean, host: ReadingTaskHost): Promise<Task> {
  const scope = host.getWorkspaceKey(), current = host.getData();
  if (!current || !host.readingEnabled) throw new Error("Reading unavailable");
  const library = await host.mutateReading(value => value);
  const linked = library.taskLinks.find(link => link.bookId === bookId && current.tasks.some(task => task.id === link.taskId));
  const existing = linked && current.tasks.find(task => task.id === linked.taskId);
  if (existing) return existing;
  const task = await prepareReadingTask(host.mutateReading, bookId, host.uid("task"), host.today, host.workspaceNow().toISOString(), host.lang);
  const latest = host.getData();
  if (!latest || scope !== host.getWorkspaceKey() || !host.isReadingActive()) throw new Error("Workspace changed");
  await host.saveNewTask({ ...latest, tasks: [...latest.tasks, task] }, task, notify);
  return task;
}
export interface ReadingUndoHost {
  getData(): PlannerData | null;
  getWorkspaceKey(): string;
  saveData(data: PlannerData, source?: "undo"): Promise<unknown>;
  preserveTimelineViewport(): void;
  markUndone(workspaceKey: string, operationId: string): void;
  showToast(message: string): void;
  lang: Language;
}
export async function undoReadingActivity(operation: TaskOperation, host: ReadingUndoHost): Promise<void> {
  const latest = host.getData();
  if (!latest || operation.workspaceKey !== host.getWorkspaceKey() || !operation.externalActivity) return;
  const restored = undoExternalActivity(latest, operation.externalActivity);
  if (restored === latest) {
    host.showToast(host.lang === "zh" ? "阅读记录后来有改动，无法安全撤销。" : "The reading record changed and cannot be safely undone.");
    return;
  }
  host.preserveTimelineViewport();
  await host.saveData(restored, "undo");
  host.markUndone(operation.workspaceKey, operation.id);
  host.showToast(t(host.lang, "toast.undone"));
}


export interface ReadingActivityHost extends ExternalActivityHistoryHost {
  getLibrary(): Promise<ReadingLibrary>;
  readingEnabled: boolean;
  ownsTimerClock: boolean;
  productDemo: boolean;
  ensureReadingTask(bookId: string, notify: boolean): Promise<Task>;
}

/** Host-owned commit path; the module is loaded only when a new Reading session is recorded. */
export async function recordWeReadActivity(session: ReadingSession, host: ReadingActivityHost): Promise<void> {
  const scope = host.getWorkspaceKey();
  if (!host.getData() || !host.readingEnabled || !host.ownsTimerClock || host.productDemo) throw new Error("Reading activity unavailable");
  const library = await host.getLibrary();
  const book = library.books.find(item => item.weread?.kind === "book" &&
    item.weread.externalId === session.bookId &&
    (item.weread.streamId === session.streamId || (!item.weread.streamId && item.weread.connectionId === session.connectionId)));
  if (!book) throw new Error("The linked WeRead book is no longer available");
  const current = host.getData();
  if (!current || scope !== host.getWorkspaceKey()) throw new Error("Workspace changed");
  const link = library.taskLinks.find(item => item.bookId === book.id && current.tasks.some(task => task.id === item.taskId));
  const task = link ? current.tasks.find(item => item.id === link.taskId)! : await host.ensureReadingTask(book.id, false);
  const latest = host.getData();
  if (!latest || scope !== host.getWorkspaceKey() || !latest.tasks.some(item => item.id === task.id)) throw new Error("Workspace changed");
  const startAt = new Date(session.startAt).toISOString(), endAt = new Date(session.endAt).toISOString();
  const result = await commitExternalCounter({ taskId: task.id, provider: "weread", streamId: session.streamId,
    fromSeconds: session.fromSeconds, toSeconds: session.toSeconds, startAt, endAt, estimated: true },
    book.title, host);
  if (result === "conflict") console.warn("[reading] overlapping activity was skipped");
  if (result === "invalid") throw new Error("Invalid WeRead activity interval");
}
