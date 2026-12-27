import { useState } from "react";
import type { Language, Project, Task } from "../types";
import { t } from "../i18n";
import { AnchoredNarrowMenu } from "./AnchoredNarrowMenu";
import { Button } from "./UiPrimitives";
import {
  UiCalendarCheckIcon,
  UiCheckIcon,
  UiChevronDownIcon,
  UiChevronRightIcon,
  UiCloseIcon,
  UiFolderIcon,
  UiFolderPlusIcon,
  UiPanelLeftCloseIcon,
  UiPanelRightCloseIcon,
  UiPlusIcon,
  UiSlidersIcon,
  UiSparklesIcon,
} from "./UiIcons";
import { taskPaneVisibilityItems, workspaceItemLabel } from "../toolbar/workspaceCustomizeModel";
import type { ResolvedWorkspaceLayout, WorkspaceLayout } from "../toolbar/layoutScope";

type Toggle = React.Dispatch<React.SetStateAction<boolean>>;

export default function ShelfOptions({
  lang, customize, shelfMoreRef, close, compactLayout, editable, shelfTreeOpen, shelfView, openQuickTaskAdd,
  setProjectFilterAnchor, addProject, groupByProject, setGroupByProject, showCompletedCandidates,
  setShowCompletedCandidates, canShowScheduled, showScheduledCandidates, setShowScheduledCandidates,
  preview, acceptAllPreviews, cancelAutoSchedule, groups, busy, plan, projects, canCollapseCandidatePanel, isRightTaskPane, collapse,
  readingEnabled, habitsEnabled, pluginGroups = [], resolvedLayout, onUpdateLayout,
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
  readingEnabled?: boolean;
  habitsEnabled?: boolean;
  pluginGroups?: readonly { id: string; name: string }[];
  resolvedLayout?: ResolvedWorkspaceLayout;
  onUpdateLayout?: (patch: WorkspaceLayout) => void;
}) {
  const zh = lang === "zh";
  const hidden = resolvedLayout?.taskPaneLayout?.hiddenActions;
  const [editingVisibility, setEditingVisibility] = useState(false);
  const visibilityItems = editingVisibility && resolvedLayout && onUpdateLayout
    ? taskPaneVisibilityItems({ lang, layout: resolvedLayout, readingEnabled, habitsEnabled, groups: pluginGroups, onUpdate: onUpdateLayout })
    : [];
  return <AnchoredNarrowMenu open anchorRef={shelfMoreRef} placement="below" focusOnOpen label={zh ? "更多候选操作" : "More task options"} onClose={() => close()} className="df-shelf-more-menu">
    {compactLayout && editable && <Button variant="ghost" onClick={() => { close(); openQuickTaskAdd(); }}><UiPlusIcon size={15} /><span>{t(lang, "fab.add")}</span></Button>}
    {compactLayout && shelfTreeOpen && <span ref={setProjectFilterAnchor} className="df-project-filter-anchor" />}
    {compactLayout && shelfTreeOpen && editable && <Button variant="ghost" onClick={() => { close(); addProject(); }}><UiFolderPlusIcon size={15} /><span>{zh ? "新建项目" : "New project"}</span></Button>}
    {compactLayout && !shelfView && <Button variant="ghost" aria-pressed={groupByProject} onClick={() => setGroupByProject((value) => !value)}><UiFolderIcon size={15} /><span>{zh ? "按项目分类" : "Group by project"}</span></Button>}
    {compactLayout && !shelfTreeOpen && <Button variant="ghost" aria-pressed={showCompletedCandidates} onClick={() => setShowCompletedCandidates((value) => !value)}><UiCheckIcon size={15} /><span>{t(lang, "candidate.showCompleted")}</span></Button>}
    {editable && !shelfTreeOpen && canShowScheduled && (compactLayout || hidden?.includes("show-scheduled")) && <Button variant="ghost" aria-pressed={showScheduledCandidates} onClick={() => setShowScheduledCandidates((show) => !show)}><UiCalendarCheckIcon size={15} /><span>{workspaceItemLabel("show-scheduled", lang)}</span></Button>}
    {compactLayout && preview && <>
      <Button variant="ghost" onClick={() => { close(); acceptAllPreviews(); }}><UiCheckIcon size={15} /><span>{t(lang, "timeline.adoptAll")}</span></Button>
      <Button variant="ghost" onClick={() => { close(); cancelAutoSchedule(); }}><UiCloseIcon size={15} /><span>{t(lang, "timeline.cancelPreview")}</span></Button>
    </>}
    {compactLayout && groupByProject && !shelfView && groups.map(([id, tasks]) => <Button key={id} variant="ghost" disabled={busy} onClick={() => { close(); plan(tasks); }}><UiSparklesIcon size={15} /><span>{zh ? "规划" : "Plan"} · {projects.find((project) => project.id === id)?.title || t(lang, "candidate.unassigned")}</span></Button>)}
    {canCollapseCandidatePanel && (compactLayout || hidden?.includes("collapse-panel")) && <Button variant="ghost" onClick={() => { close(); collapse(); }}>{isRightTaskPane ? <UiPanelRightCloseIcon size={15} /> : <UiPanelLeftCloseIcon size={15} />}<span>{t(lang, "candidate.collapse")}</span></Button>}
    {!compactLayout && editable && <>
      {resolvedLayout && onUpdateLayout && <>
        <Button variant="ghost" aria-expanded={editingVisibility} onClick={() => setEditingVisibility((value) => !value)}>
          {editingVisibility ? <UiChevronDownIcon size={15} /> : <UiChevronRightIcon size={15} />}
          <span>{zh ? "编辑显示项" : "Edit visible items"}</span>
        </Button>
        {visibilityItems.map((item) => (
          <Button key={item.id} variant="ghost" role="menuitemcheckbox" aria-checked={item.checked} onClick={() => { if (item.id === "more-options" && item.checked) close(); item.toggle(); }}>
            {item.checked ? <UiCheckIcon size={15} /> : <span className="df-menu-check-spacer" aria-hidden="true" />}
            <span>{item.label}</span>
          </Button>
        ))}
      </>}
      <Button variant="ghost" onClick={() => { close(); customize(); }}><UiSlidersIcon size={15} /><span>{zh ? "自定义图标…" : "Customize icons…"}</span></Button>
    </>}
  </AnchoredNarrowMenu>;
}
