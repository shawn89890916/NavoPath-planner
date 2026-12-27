import { useState } from "react";
import type { Language, Project, SavedTaskFilter } from "../types";
import { priorities, scopes } from "../utils/taskFilters";
import { Button, Input, Modal } from "./UiPrimitives";

function toggle<T>(values: T[] = [], value: T) {
  return values.includes(value) ? values.filter(v => v !== value) : [...values, value];
}

export default function TaskFilterModal({ lang, projects, filter, filters, activeId, onClose, onSave: commit }: {
  lang: Language;
  projects: Project[];
  filter?: SavedTaskFilter;
  onClose: () => void;
  filters: SavedTaskFilter[];
  activeId: string;
  onSave: (filters: SavedTaskFilter[], id?: string) => void;
}) {
  const [draft, setDraft] = useState<SavedTaskFilter>(() => filter ?? { id: crypto.randomUUID(), name: "", dateScope: "all" });
  const [confirm, setConfirm] = useState(false);
  function onSave(value?: SavedTaskFilter) {
    const next = filters.flatMap(f => f.id !== filter?.id ? [f] : value ? [value] : []);
    if (!filter && value) next.push(value);
    commit(next, value?.id ?? (filter?.id === activeId ? "" : undefined));
  }
  const zh = lang === "zh";
  const title = filter ? (zh ? "编辑筛选" : "Edit filter") : (zh ? "新建筛选" : "New filter");
  return <Modal label={title} onClose={onClose} className="df-filter-modal" onKeyDown={event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  }}>
    <form onSubmit={event => {
      event.preventDefault();
      if (draft.name.trim()) onSave({ ...draft, name: draft.name.trim() });
    }}>
      <strong>{title}</strong>
      <Input autoFocus required aria-label={zh ? "筛选名称" : "Filter name"} placeholder={zh ? "筛选名称" : "Filter name"}
        maxLength={40} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
      <fieldset><legend>{zh ? "计划与截止日期" : "Plan and deadline"}</legend>
        {scopes.map((dateScope, i) => <Button type="button" variant="ghost" key={dateScope} aria-pressed={draft.dateScope === dateScope}
          onClick={() => setDraft({ ...draft, dateScope })}>
          {(zh ? ["全部", "今天", "明天", "以后", "7 天内截止", "已逾期"] : ["All", "Today", "Tomorrow", "Later", "Due within 7 days", "Overdue"])[i]}
        </Button>)}
      </fieldset>
      <fieldset><legend>{zh ? "项目" : "Projects"}</legend>
        <Button type="button" variant="ghost" aria-pressed={!draft.projectIds?.length} onClick={() => setDraft({ ...draft, projectIds: [] })}>{zh ? "全部" : "All"}</Button>
        {projects.map(p => <Button type="button" variant="ghost" key={p.id} aria-pressed={!!draft.projectIds?.includes(p.id)}
          onClick={() => setDraft({ ...draft, projectIds: toggle(draft.projectIds, p.id) })}>{p.title}</Button>)}
      </fieldset>
      <fieldset><legend>{zh ? "优先级" : "Priority"}</legend>
        {priorities.map((p, i) => <Button type="button" variant="ghost" key={p} aria-pressed={!!draft.priorities?.includes(p)}
          onClick={() => setDraft({ ...draft, priorities: toggle(draft.priorities, p) })}>{(zh ? ["高", "中", "低"] : ["High", "Medium", "Low"])[i]}</Button>)}
      </fieldset>
      <fieldset><legend>{zh ? "最大估时" : "Maximum estimate"}</legend>
        {[undefined, 15, 30, 60].map(m => <Button type="button" variant="ghost" key={m || 0} aria-pressed={draft.maxMinutes === m}
          onClick={() => setDraft({ ...draft, maxMinutes: m })}>{m ? "≤ " + m + "m" : zh ? "不限" : "Any"}</Button>)}
      </fieldset>
      <label><input type="checkbox" checked={!!draft.includeScheduled} onChange={e => setDraft({ ...draft, includeScheduled: e.target.checked })} /> {zh ? "显示已安排" : "Include scheduled"}</label>
      <footer>
        {filter && <Button type="button" variant="ghost" onClick={() => confirm ? onSave() : setConfirm(true)}>
          {confirm ? (zh ? "确认删除" : "Confirm deletion") : (zh ? "删除" : "Delete")}
        </Button>}
        <Button type="button" variant="ghost" onClick={onClose}>{zh ? "取消" : "Cancel"}</Button>
        <Button type="submit" disabled={!draft.name.trim()}>{zh ? "保存" : "Save"}</Button>
      </footer>
    </form>
  </Modal>;
}
