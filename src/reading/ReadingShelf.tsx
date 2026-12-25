import { useState, type ReactNode } from "react";
import { t } from "../i18n";
import WeReadShelfSync,{WeReadBookActions} from "./WeReadShelfSync";
import { UiChevronDownIcon } from "../components/UiIcons";
import type { Language, Task, TimeEntry } from "../types";
import { Button, Input } from "../components/UiPrimitives";
import { EditorRemove } from "../components/EntityEditor";
import { useMenuBindings } from "../components/WorkspaceMenus";
import { TaskGroup } from "../components/TaskBlock";
import { createBook, deleteBook, groupReadingBooks, readingTotals, restoreDeletedBook, undoReadingBookChange, updateBook, type ReadingBook, type ReadingLibrary, type ReadingProgress, type ReadingStatus } from "./model";
import "./ReadingShelf.css";

export type ReadingMutate = (change: (library: ReadingLibrary) => ReadingLibrary) => Promise<ReadingLibrary>;
type Props = {
  library: ReadingLibrary | null; busy: boolean; error: string; lang: Language;
  onCreateTask: (bookId: string) => Promise<void>;
};
function ReadingTaskComposer({ library, busy, error, lang, onCreateTask }: Props) {
  const zh = lang === "zh";
  const [selected, setSelected] = useState("");
  const [failed, setFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const books = library?.books.filter(book => book.status !== "finished") ?? [];
  const selectedId = books.some(book => book.id === selected) ? selected : books[0]?.id ?? "";
  if (!library) return <p className="reading-muted" role="status">{error ? (zh ? "书架暂不可用，请重新打开窗口。" : "Library unavailable. Reopen the window.") : (zh ? "正在读取书架…" : "Loading library…")}</p>;
  if (!books.length) return <p className="reading-muted">{zh ? "在书架添加一本待阅读的书。" : "Add a book to your shelf first."}</p>;
  const pending = busy || submitting;
  return <form className="reading-composer" aria-busy={pending || undefined} onSubmit={event => {
    event.preventDefault(); setFailed(false);
    if (selectedId && !pending) {
      setSubmitting(true);
      void onCreateTask(selectedId).catch(() => setFailed(true)).finally(() => setSubmitting(false));
    }
  }}>
    <label className="reading-composer-picker">
      <select className="reading-composer-select" aria-label={zh ? "选择书籍" : "Choose a book"} value={selectedId} onChange={event => setSelected(event.target.value)} disabled={pending}>
        {books.map(book => <option key={book.id} value={book.id}>{book.title}</option>)}
      </select>
      <UiChevronDownIcon size={13} className="reading-composer-chevron" aria-hidden="true" />
    </label>
    <Button type="submit" variant="secondary" className="reading-composer-submit" disabled={pending || !selectedId} aria-label={zh ? "添加阅读任务" : "Add reading task"}>{submitting ? (zh ? "添加中…" : "Adding…") : busy ? (zh ? "保存中…" : "Saving…") : (zh ? "+ 添加阅读" : "+ Add reading")}</Button>
    {failed && <p role="alert" className="reading-muted">{zh ? "未能创建任务，请重试。" : "Task could not be created. Try again."}</p>}
  </form>;
}

export function ReadingTaskGroup(props: Props & { count: number; onOpenLibrary?: () => void; children: ReactNode }) {
  const menus = useMenuBindings();
  const [expanded, setExpanded] = useState(true);
  const zh = props.lang === "zh";
  return <TaskGroup
    headerMenu={menus?.bind(b => b.buildReadingGroupContextMenu({
      lang: props.lang, expanded, canOpen: Boolean(props.onOpenLibrary), run: cmd => {
        if (cmd === "view") props.onOpenLibrary?.();
        if (cmd === "expand" || cmd === "collapse") setExpanded(cmd === "expand");
      },
    }))}
    className="df-reading-candidate-group"
    dotColor="var(--navo-sage)"
    title={zh ? "阅读" : "Reading"}
    expanded={expanded}
    onToggleExpand={() => setExpanded(value => !value)}
    count={<span className="reading-actions"><button type="button" className="df-group-inline-action" disabled={!props.onOpenLibrary} onClick={props.onOpenLibrary}>{zh ? "书架" : "Library"}</button><span className="reading-muted" title={zh ? `当前阅读任务数：${props.count}` : `Reading tasks: ${props.count}`}>{zh ? `阅读任务 ${props.count}` : `${props.count} tasks`}</span></span>}
  >
    {props.children}<ReadingTaskComposer {...props} />
  </TaskGroup>;
}

const statusNames = {
  "to-read": ["准备读", "To read"], reading: ["正在读", "Reading"], finished: ["已读完", "Finished"],
} as const;
const statuses = Object.keys(statusNames) as ReadingStatus[];
const progressText = (p: ReadingProgress, zh: boolean) => p.unit === "percent" ? p.current + "%" : p.current + (p.total === undefined ? "" : "/" + p.total) + (p.unit === "pages" ? (zh ? " 页" : " pages") : (zh ? " 章" : " chapters"));

function BookEditor({ book, zh, busy, onSave, onCancel, onDelete }: {
  book?: ReadingBook; zh: boolean; busy: boolean;
  onSave: (patch: { title: string; author: string; status: ReadingStatus; progress: ReadingProgress }) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => Promise<void>;
}) {
  const [title, setTitle] = useState(book?.title ?? "");
  const [author, setAuthor] = useState(book?.author ?? "");
  const [status, setStatus] = useState<ReadingStatus>(book?.status ?? "to-read");
  const [statusTouched, setStatusTouched] = useState(false);
  const [unit, setUnit] = useState<ReadingProgress["unit"]>(book?.progress.unit ?? "percent");
  const [current, setCurrent] = useState(String(book?.progress.current ?? 0));
  const [total, setTotal] = useState(book && book.progress.unit !== "percent" ? String(book.progress.total ?? "") : "");
  const [error, setError] = useState(false);
  const onCurrentChange = (nextValue: string) => {
    setCurrent(nextValue);
    const num = Number(nextValue);
    if (!statusTouched && status === "to-read" && Number.isFinite(num) && num > 0) {
      setStatus("reading");
    }
  };
  return <form className="reading-editor" onSubmit={event => {
    event.preventDefault(); setError(false);
    const progress: ReadingProgress = unit === "percent" ? { unit, current: Number(current) } : { unit, current: Number(current), ...(total.trim() ? { total: Number(total) } : {}) };
    void onSave({ title, author, status, progress }).catch(() => setError(true));
  }}>
    <label>{zh ? "书名" : "Title"}<Input required value={title} onChange={event => setTitle(event.target.value)} maxLength={240} disabled={busy} /></label>
    <label>{zh ? "作者" : "Author"}<Input value={author} onChange={event => setAuthor(event.target.value)} maxLength={240} disabled={busy} /></label>
    <label>{zh ? "状态" : "Status"}<select className="ui-input" value={status} onChange={event => { setStatusTouched(true); setStatus(event.target.value as ReadingStatus); }} disabled={busy}>{statuses.map(value => <option key={value} value={value}>{statusNames[value][zh ? 0 : 1]}</option>)}</select></label>
    <label>{zh ? "进度单位" : "Progress unit"}<select className="ui-input" value={unit} onChange={event => { setUnit(event.target.value as ReadingProgress["unit"]); setCurrent("0"); setTotal(""); }} disabled={busy}><option value="percent">{zh ? "百分比" : "Percent"}</option><option value="pages">{zh ? "页数" : "Pages"}</option><option value="chapters">{zh ? "章节" : "Chapters"}</option></select></label>
    <label>{zh ? "已读" : "Read"}<Input required type="number" min={0} max={unit === "percent" ? 100 : undefined} step={unit === "percent" ? "any" : 1} value={current} onChange={event => onCurrentChange(event.target.value)} disabled={busy} /></label>
    {unit !== "percent" && <label>{zh ? "总数（可选）" : "Total (optional)"}<Input type="number" min={1} step={1} value={total} onChange={event => setTotal(event.target.value)} disabled={busy} /></label>}
    <p className="reading-muted">{zh ? "进度达到 100% 不会自动标为已读完；填大于 0 的进度会自动切至“正在读”，也可手动修改。" : "Reaching 100% never marks a book finished automatically; entering progress above 0 switches To read to Reading unless you choose a status."}</p>
    {error && <p className="reading-muted" role="alert">{zh ? "无法保存，请检查书名、进度及连接状态。" : "Unable to save. Check the title, progress and connection."}</p>}
    <div className="reading-actions">{book && onDelete && <EditorRemove confirmLabel={zh ? "确认删除" : "Confirm"} disabled={busy} onClick={() => void onDelete().catch(() => setError(true))}>{zh ? "删除" : "Delete"}</EditorRemove>}<Button variant="ghost" onClick={onCancel} disabled={busy}>{zh ? "取消" : "Cancel"}</Button><Button variant="primary" type="submit" disabled={busy || !title.trim()}>{zh ? "保存" : "Save"}</Button></div>
  </form>;
}
export default function ReadingShelf({ account, library, busy, error, lang, onCreateTask, mutate, tasks, entries, engagementEnabled, showUndoToast, showToast, onOpenSettings }: Props & {
  account:string;
  mutate: ReadingMutate; tasks: readonly Task[]; entries: readonly TimeEntry[]; engagementEnabled: boolean;
  showUndoToast: (message: string, actionLabel: string, onUndo: () => void) => void;
  showToast: (message: string) => void;
  onOpenSettings?: () => void;
}) {
  const zh = lang === "zh";
  const [editor, setEditor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [detail,setDetail]=useState<string|null>(null);
  const menus = useMenuBindings();
  const [collapsed,setCollapsed]=useState<ReadingStatus[]>(["finished"]);
  if (!library) return <p className="reading-muted" role="status">{error ? (zh ? "无法读取书架，请重新打开窗口。" : "Library unavailable. Reopen the window.") : (zh ? "正在读取书架…" : "Loading library…")}</p>;
  const groups = groupReadingBooks(library);
  const book = library.books.find(item => item.id === editor);
  const run = (action: () => Promise<void>) => { setFailed(false); void action().catch(() => setFailed(true)); };
  const handleDeleteBook = async (target: ReadingBook) => {
    let removed: { book: ReadingBook; removedLinks: ReadingLibrary["taskLinks"] } | undefined;
    await mutate(current => {
      const result = deleteBook(current, target.id);
      removed = { book: result.book, removedLinks: result.removedLinks };
      return result.library;
    });
    if (editor === target.id) setEditor(null);
    if (detail === target.id) setDetail(null);
    if (removed) {
      const snapshot = removed;
      showUndoToast(zh ? `已删除《${target.title}》` : `Deleted "${target.title}"`, t(lang, "toast.undo"), () => {
        void mutate(current => restoreDeletedBook(current, snapshot.book, snapshot.removedLinks))
          .then(() => showToast(t(lang, "toast.undone")))
          .catch(() => showToast(zh ? "无法恢复该书籍。" : "Unable to restore this book."));
      });
    }
  };
  return <section className="reading-shelf" aria-label={zh ? "阅读书架" : "Reading shelf"}>
    <header className="reading-heading"><div><h2>{zh ? "书架" : "Library"}</h2><p className="reading-muted">{zh ? "管理书籍与阅读进度" : "Books and reading progress"}</p></div><Button variant="primary" disabled={busy} onClick={() => setEditor("new")}>{zh ? "添加书籍" : "Add book"}</Button></header>
    <WeReadShelfSync key={account} account={account} library={library} mutate={mutate} zh={zh} busy={busy} onOpenSettings={onOpenSettings} refreshToken={String(entries.length)+":"+tasks.filter(t=>t.completed&&library.taskLinks.some(link=>link.taskId===t.id)).length}/>
    {editor && (editor === "new" || book) && <BookEditor key={editor} book={book} zh={zh} busy={busy} onCancel={() => setEditor(null)} onDelete={book ? () => handleDeleteBook(book) : undefined} onSave={async patch => {
      const now = new Date().toISOString();
      const id = book?.id ?? crypto.randomUUID();
      let before: ReadingBook | undefined;
      const saved = await mutate(current => {
        before = current.books.find(item => item.id === id);
        if (book && (!before || JSON.stringify(before) !== JSON.stringify(book))) throw new Error("Book changed on another device");
        return updateBook(book ? current : createBook(current, { id, title: patch.title, author: patch.author, now }), id, patch, now);
      });
      setEditor(null);
      const after = saved.books.find(item => item.id === id)!;
      showUndoToast(zh ? "已保存书籍" : "Book saved", t(lang, "toast.undo"), () => {
        void mutate(library => undoReadingBookChange(library, before, after))
          .then(() => showToast(t(lang, "toast.undone"))).catch(() => showToast(zh ? "书籍已发生变化，无法安全撤销。" : "The book changed and cannot be safely undone."));
      });
    }} />}
    {failed && <p role="alert" className="reading-muted">{zh ? "操作失败，请重试。" : "Action failed. Try again."}</p>}
    {(["reading","to-read","finished"] as ReadingStatus[]).map(status => <TaskGroup key={status} className="reading-shelf-group" dotColor={status === "reading" ? "var(--navo-sage)" : status === "to-read" ? "var(--accent-active)" : "var(--text-muted)"} title={statusNames[status][zh ? 0 : 1]} expanded={!collapsed.includes(status)} onToggleExpand={()=>setCollapsed(old=>old.includes(status)?old.filter(v=>v!==status):[...old,status])} count={groups[status].length}>
      {!collapsed.includes(status)&&groups[status].length === 0 && <p className="reading-muted">{zh ? "暂无书籍" : "No books"}</p>}
      {!collapsed.includes(status)&&groups[status].map(item => {
        const totals = detail===item.id?readingTotals(library, item.id, tasks, entries, engagementEnabled):null;
        const progress = item.progress.unit === "percent" ? item.progress.current : item.progress.total ? item.progress.current / item.progress.total * 100 : null;
        return <article className="reading-book" key={item.id}
          {...menus?.bind(b => b.buildReadingBookContextMenu({
            lang, busy, expanded: detail === item.id, canAdd: status !== "finished",
            run: cmd => {
              if (cmd === "view") setDetail(old => old === item.id ? null : item.id);
              if (cmd === "details" && !busy) setEditor(item.id);
              if (cmd === "new" && !busy && status !== "finished") run(() => onCreateTask(item.id));
              if (cmd === "delete" && !busy) run(() => handleDeleteBook(item));
            },
          }))}>
          <header className="reading-book-header">{item.weread?.cover&&!item.weread.private&&/^https:\/\/[^/]+\.(?:qq\.com|qpic\.cn)\//i.test(item.weread.cover)&&<img className="reading-cover" src={item.weread.cover} alt="" loading="lazy" referrerPolicy="no-referrer"/>}<button className="reading-book-title" type="button" onClick={() => setDetail(old=>old===item.id?null:item.id)} aria-expanded={detail===item.id}>{item.title}</button><span className="reading-muted">{item.weread?.managed&&item.weread.percent===undefined?(zh?"待同步":"Not synced"):progressText(item.progress, zh)}</span></header>
          <p className="reading-muted">{item.author}{item.weread?(zh?" · 微信读书":" · WeRead"):""}</p>
          {progress !== null && !(item.weread?.managed&&item.weread.percent===undefined) && <progress aria-label={zh ? "阅读进度" : "Reading progress"} max={100} value={progress} />}
          {detail===item.id&&totals&&<><WeReadBookActions book={item} account={account} mutate={mutate} zh={zh} busy={busy}/><p className="reading-muted">{zh ? "计划" : "Planned"} {Math.round(totals.plannedMinutes)}m · {zh ? "实际" : "Actual"} {Math.round(totals.actualMinutes)}m{totals.weightedMinutes !== null ? " · " + (zh ? "加权" : "Weighted") + " " + Math.round(totals.weightedMinutes) + "m" : ""}</p>
          <div className="reading-actions"><EditorRemove key={item.id} confirmLabel={zh ? "确认删除" : "Confirm"} disabled={busy} onClick={() => run(() => handleDeleteBook(item))}>{zh ? "删除" : "Delete"}</EditorRemove><Button variant="ghost" disabled={busy} onClick={() => setEditor(item.id)}>{item.weread?.managed?(zh?"手动编辑":"Edit manually"):(zh ? "编辑进度" : "Edit progress")}</Button>{status !== "finished" && <Button variant="secondary" disabled={busy} onClick={() => run(() => onCreateTask(item.id))}>{zh ? "添加阅读任务" : "Add reading task"}</Button>}</div></>}
        </article>;
      })}
    </TaskGroup>)}
  </section>;
}
