import type { Language, Project, Task } from "../types";
import { t } from "../i18n";
import { AnchoredNarrowMenu } from "./AnchoredNarrowMenu";
import { Button } from "./UiPrimitives";
import { UiListChecksIcon, UiCalendarCheckIcon, UiCheckIcon, UiCloseIcon, UiFolderIcon, UiFolderPlusIcon, UiPanelLeftCloseIcon, UiPanelRightCloseIcon, UiPlusIcon, UiSparklesIcon } from "./UiIcons";

type Toggle = React.Dispatch<React.SetStateAction<boolean>>;

export default function ShelfOptions({
  lang, customize, shelfMoreRef, close, compactLayout, editable, shelfTreeOpen, shelfView, openQuickTaskAdd,
  setProjectFilterAnchor, addProject, groupByProject, setGroupByProject, showCompletedCandidates,
  setShowCompletedCandidates, canShowScheduled, showScheduledCandidates, setShowScheduledCandidates,
  preview, acceptAllPreviews, cancelAutoSchedule, groups, busy, plan, projects, canCollapseCandidatePanel, isRightTaskPane, collapse,
}: {
  lang: Language;
  customize: () => void;
  shelfMoreRef: React.RefObject<HTMLButtonElement | null>;
  close: () => void;
  compactLayout: boolean;
  editable: boolean;
  shelfTreeOpen: boolean;
  shelfView: boolean;
  openQuickTaskAdd: () => void;
  setProjectFilterAnchor: React.Ref<HTMLSpanElement>;
  addProject: () => void;
  groupByProject: boolean;
  setGroupByProject: Toggle;
  showCompletedCandidates: boolean;
  setShowCompletedCandidates: Toggle;
  canShowScheduled: boolean;
  showScheduledCandidates: boolean;
  setShowScheduledCandidates: Toggle;
  preview: boolean;
  acceptAllPreviews: () => void;
  cancelAutoSchedule: () => void;
  groups: [string, Task[]][];
  busy: boolean;
  plan: (tasks: Task[]) => void;
  projects: Project[];
  canCollapseCandidatePanel: boolean;
  isRightTaskPane: boolean;
  collapse: () => void;
}) {
  return <AnchoredNarrowMenu open anchorRef={shelfMoreRef} placement="below" focusOnOpen label={lang === "zh" ? "更多候选操作" : "More task options"} onClose={() => close()} className="df-shelf-more-menu">
    {!compactLayout && editable && <Button variant="ghost" onClick={() => { close(); customize(); }}><UiListChecksIcon size={15} />{lang === "zh" ? "自定义任务区" : "Customize task pane"}</Button>}
    {compactLayout && editable && <Button variant="ghost" onClick={() => { close(); openQuickTaskAdd(); }}><UiPlusIcon size={15} /><span>{t(lang, "fab.add")}</span></Button>}
    {compactLayout && shelfTreeOpen && <span ref={setProjectFilterAnchor} className="df-project-filter-anchor" />}
    {compactLayout && shelfTreeOpen && editable && <Button variant="ghost" onClick={() => { close(); addProject(); }}><UiFolderPlusIcon size={15} /><span>{lang === "zh" ? "新建项目" : "New project"}</span></Button>}
    {compactLayout && !shelfView && <Button variant="ghost" aria-pressed={groupByProject} onClick={() => setGroupByProject((value) => !value)}><UiFolderIcon size={15} /><span>{lang === "zh" ? "按项目分类" : "Group by project"}</span></Button>}
    {compactLayout && !shelfTreeOpen && <Button variant="ghost" aria-pressed={showCompletedCandidates} onClick={() => setShowCompletedCandidates((value) => !value)}><UiCheckIcon size={15} /><span>{t(lang, "candidate.showCompleted")}</span></Button>}
    {editable && !shelfTreeOpen && canShowScheduled && <Button variant="ghost" aria-pressed={showScheduledCandidates} onClick={() => setShowScheduledCandidates((show) => !show)}><UiCalendarCheckIcon size={15} /><span>{lang === "zh" ? "显示已安排" : "Show scheduled"}</span></Button>}
    {compactLayout && preview && <>
      <Button variant="ghost" onClick={() => { close(); acceptAllPreviews(); }}><UiCheckIcon size={15} /><span>{t(lang, "timeline.adoptAll")}</span></Button>
      <Button variant="ghost" onClick={() => { close(); cancelAutoSchedule(); }}><UiCloseIcon size={15} /><span>{t(lang, "timeline.cancelPreview")}</span></Button>
    </>}
    {compactLayout && groupByProject && !shelfView && groups.map(([id, tasks]) => <Button key={id} variant="ghost" disabled={busy} onClick={() => { close(); plan(tasks); }}><UiSparklesIcon size={15} /><span>{lang === "zh" ? "规划" : "Plan"} · {projects.find((project) => project.id === id)?.title || t(lang, "candidate.unassigned")}</span></Button>)}
    {canCollapseCandidatePanel && <Button variant="ghost" onClick={() => { close(); collapse(); }}>{isRightTaskPane ? <UiPanelRightCloseIcon size={15} /> : <UiPanelLeftCloseIcon size={15} />}<span>{t(lang, "candidate.collapse")}</span></Button>}
  </AnchoredNarrowMenu>;
}
