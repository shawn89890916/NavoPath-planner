import type { Language, SavedTaskFilter } from "../types";
import { intents, intentLabel, type Intent } from "../utils/dailyIntent";
import { AnchoredNarrowMenu } from "./AnchoredNarrowMenu";
import type { ExtensionContribution } from "../extensions/types";
import { UiListChecksIcon, UiListTreeIcon, UiKanbanIcon, UiMatrixIcon, UiListIcon, UiPencilIcon, UiPlusIcon } from "./UiIcons";
import { Button, IconButton } from "./UiPrimitives";

function CandidateViewIcon({ view }: { view: ExtensionContribution }) {
  if (view.owner === "official:reading") return <UiListChecksIcon size={16} />;
  const mode = view.nativeMode;
  if (mode && mode !== "metrics" && mode !== "activity-history") {
    const Icon = { tree: UiListTreeIcon, list: UiListChecksIcon, kanban: UiKanbanIcon, eisenhower: UiMatrixIcon }[mode];
    return <Icon size={16} />;
  }
  return <>{view.iconUrl && <img src={view.iconUrl} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />}<UiListIcon size={16} /></>;
}

export default function FilterChoices({ lang, filters, intent, activeFilter, onSelect, onEdit,
  anchor, label, views, selected, name, preload, onView, onClose,
}: {
  anchor: React.RefObject<HTMLButtonElement | null>;
  label: string;
  views: ExtensionContribution[];
  selected: string;
  name: (view: ExtensionContribution, lang: Language) => string;
  preload: () => void;
  onView: (id: string) => void;
  onClose: () => void;
  lang: Language;
  filters: SavedTaskFilter[];
  intent?: Intent | "all";
  activeFilter?: SavedTaskFilter;
  onSelect: (intent: Intent | "all", id?: string) => void;
  onEdit: (filter: SavedTaskFilter | null) => void;
}) {
  return <AnchoredNarrowMenu open anchorRef={anchor} placement="below" focusOnOpen label={label} onClose={onClose}
    className="df-shelf-view-menu" intentPreload={preload}>
    {[...intents, "all" as const].map(key => <Button key={key} variant="ghost" aria-pressed={intent === key}
      onClick={() => onSelect(key)}>
      {key === "all" ? (lang === "zh" ? "全部未安排" : "All unscheduled") : intentLabel(key, lang)}
    </Button>)}
    {filters.map(f => <div key={f.id} className="df-filter-row">
      <Button variant="ghost" aria-pressed={activeFilter === f} onClick={() => onSelect("today", f.id)}>{f.name}</Button>
      <IconButton icon={<UiPencilIcon size={14} />} label={(lang === "zh" ? "编辑 " : "Edit ") + f.name} onClick={() => onEdit(f)} />
    </div>)}
    <Button variant="ghost" disabled={filters.length >= 20} onClick={() => onEdit(null)}><UiPlusIcon size={15} />{lang === "zh" ? "新建筛选" : "New filter"}</Button>
    <hr />
    {views.map(view => <Button key={view.id} variant="ghost" aria-pressed={selected === view.id}
      data-intent-preload={view.nativeMode ? "" : undefined} onPointerEnter={view.nativeMode ? preload : undefined}
      onFocus={view.nativeMode ? preload : undefined} onClick={() => onView(view.id)}>
      <CandidateViewIcon view={view} />{name(view, lang)}
    </Button>)}
  </AnchoredNarrowMenu>;
}
