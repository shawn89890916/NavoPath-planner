import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const main = (readFileSync(resolve(__dirname, "main.tsx"), "utf8") + readFileSync(resolve(__dirname, "EditDrawer.tsx"), "utf8") + readFileSync(resolve(__dirname, "settings/WorkflowSettings.tsx"), "utf8") + readFileSync(resolve(__dirname, "SettingsPanel.tsx"), "utf8") + readFileSync(resolve(__dirname, "components/MobileQuickAddButton.tsx"), "utf8") + readFileSync(resolve(__dirname, "components/OnboardingGuide.tsx"), "utf8") + readFileSync(resolve(__dirname, "WorkspacePresentation.tsx"), "utf8") + readFileSync(resolve(__dirname, "AiPanel.tsx"), "utf8")).replace(/\r\n/g, "\n");
const appCss = (readFileSync(resolve(__dirname, "app.css"), "utf8") + readFileSync(resolve(__dirname, "settings/SettingsPanel.css"), "utf8")).replace(/\r\n/g, "\n");
const planningCss = readFileSync(resolve(__dirname, "PlanningView.css"), "utf8");
const defaults = readFileSync(resolve(__dirname, "defaultSettings.ts"), "utf8");
const planning = readFileSync(resolve(__dirname, "PlanningView.tsx"), "utf8");

describe("timeline mouse hover contracts", () => {
  it("clears only the departing task and keeps resize targets inside their blocks", () => {
    const block = readFileSync(resolve(__dirname, "components/TaskBlock.tsx"), "utf8");
    expect(block).toContain("onPointerLeave={props.onPointerLeave}");
    expect(main).toContain('onHover(current => current === task.id ? "" : current)');
    expect(main).toContain('"mouse-hovered": hovered && !preview ? "true" : undefined');
    expect(appCss).toMatch(/\[data-mouse-hovered="true"\] \.df-resize-dot\.top\s*\{[^}]*top:\s*0;/);
    expect(appCss).toMatch(/\[data-mouse-hovered="true"\] \.df-resize-dot\.bottom\s*\{[^}]*bottom:\s*0;/);
    expect(appCss).not.toContain(':has(> .df-block-project-wrap) .df-time-card-row');
  });

  it("limits mouse resize hits to the grabber instead of the task body", () => {
    const handle = appCss.match(/\[data-mouse-hovered="true"\] \.df-resize-dot\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(handle).toContain("width: min(56px, 90%)");
    expect(handle).toContain("height: min(12px, 45%)");
    expect(appCss).not.toContain('[data-mouse-hovered="true"] .df-resize-dot::before');
    expect(appCss).toContain("button:not([role=\"switch\"]):not(.df-task-block-check):not(.df-resize-dot):not(.df-timeline-draft-handle)");
  });

  it("keeps the engagement border visible on hover and in narrow timeline columns", () => {
    expect(appCss).toMatch(/#root \.df-app \.df-task-block\[data-task-appearance\]\[data-task-variant="scheduled"\]\s*\{\s*overflow:\s*visible;/);
    expect(appCss).not.toMatch(/\[data-mouse-hovered="true"\]\s*\{[^}]*overflow\s*:\s*(?:hidden|clip)/);
    expect(appCss).toMatch(/\.df-time-block \.df-time-card-shell\s*\{[^}]*overflow:\s*hidden;/);
    expect(appCss).toContain('clip-path: inset(0 0 calc(100% - var(--task-engagement)) 0);');
    expect(main).not.toContain('if (cs.isNarrow) overflow = "hidden"');
  });
});

describe("portrait interaction contracts", () => {
  it("opens the shared add short sheet with the clicked project in compact layouts", () => {
    const sheet = readFileSync(resolve(__dirname, "MobileTaskSummary.tsx"), "utf8");
    expect(main).toContain("if (compactLayout) return openQuickTaskAdd(projectId);");
    expect(main).toContain("if (compactLayout) return openQuickTaskAdd(projectId, true);");
    expect(main).toContain('if (projectId !== undefined) setQuickProjectId(projectId === "__unassigned__" ? "" : projectId);');
    expect(main).toContain('quickAddTask(title, !mobileQuickAddFromProjectTree);');
    expect(main).toContain('addToToday ? { ...task, plannedForDate: targetDate, executionLane: "candidate", order: Date.now() } : task');
    expect(main).toContain("projectId={quickProjectId}");
    expect(sheet).toContain('titleInputRef={titleInputRef}');
    expect(sheet).toContain('autoFocus onTitleChange={props.onTitleChange}');
    expect(sheet).toContain('?.focus({ preventScroll: true })');
  });

  it("opens the task short sheet on the second tap after selection", () => {
    expect(main).toContain("function selectTimelineTask(task: Task, event: React.MouseEvent)");
    expect(main).toContain("if (resizeHintTaskId === taskId)");
    expect(main).toContain("openTaskEdit(task);");
    expect(main).toContain("onSelect={(event) => selectTimelineTask(task, event)}");
  });

  it("does not use returned-unfinished status as a resize lock", () => {
    expect(main).toContain("const canResize = !isEvent && !hasRecurringRule(task);");
    expect(main).not.toContain("const canResize = !isEvent && !isReturnedUnfinished");
  });

  it("uses one detail drawer to create tasks, projects, and habits", () => {
    expect(main).not.toContain("quickAddDetail");
    expect(main).toContain('className="df-drawer df-task-detail df-entity-editor df-create-editor"');
    expect(main).toContain('(["task", "project", "habit"] as const).map');
    expect(main).toContain('isTask && !props.editing && <section className="df-detail-time-range"');
    expect(main).toContain('className="df-create-editor-actions"');
  });

  it("gives portrait users a direct schedule action and teaches long-press in onboarding", () => {
    expect(main).toContain('onMobileSchedule={mobileExecution ? () => startMobilePlacement(task.id) : undefined}');
    expect(main).toContain('onMobileSchedule();');
    expect(main).toContain('Press and hold to drag onto the timeline, or tap Plan to schedule it');
    expect(main).toContain('hidden={compactFloatingActionsHidden && !mobilePlacement}');
    expect(main).not.toContain('df-schedule-drop-guide');
  });

  it("gives compact date and timeline view controls 44 pixel hit areas", () => {
    expect(appCss).toMatch(/\.df-compact-date-arrow\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);
    expect(appCss).toMatch(/\.df-compact-view-trigger\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);
    expect(appCss).toMatch(/\.df-compact-view-trigger select\s*\{[^}]*inset:\s*0;[^}]*width:\s*100%;[^}]*height:\s*100%;/);
  });

  it("keeps touch candidate drag hold, automatic schedule switching, and both cross-day modes", () => {
    expect(main).toContain('let holdReady = !(source === "candidate" && event.pointerType === "touch");');
    expect(main).toContain("const holdTimer = holdReady ? undefined : window.setTimeout(() => {");
    expect(main).toContain('setCompactExecuteView("schedule");\n          window.requestAnimationFrame(() => updateTarget(pointerEvent));');
    expect(main).toContain('if (monthDate) void moveTaskToMonthDate(task, date);');
    expect(defaults).toContain("continuousCrossDayScroll: true");
    expect(main).toContain("settings?.continuousCrossDayScroll !== false");
    expect(main).toContain('onChange={(next) => onSave({ continuousCrossDayScroll: next })}');
    expect(main).toContain('data-cross-day-scroll={settings.continuousCrossDayScroll !== false ? "true" : "false"}');
  });

  it("disables workspace text selection and touch callouts while keeping editors selectable", () => {
    expect(appCss).toMatch(/:where\(body:has\(> #root > \.df-app\)\) \{[^}]*user-select: none;[^}]*-webkit-touch-callout: none;/);
    expect(appCss).toMatch(/:where\(body:has\(> #root > \.df-app\)\) :is\(input, textarea, select, \[contenteditable\]:not\(\[contenteditable="false"\]\)\) \{[^}]*user-select: text;[^}]*-webkit-touch-callout: default;/);
  });

  it("keeps project filters in the shelf header, checkboxes compact, and the dock at the viewport edge", () => {
    expect(main).toContain('ref={setProjectFilterAnchor} className="df-project-filter-anchor"');
    expect(appCss).toMatch(/\.mode-execute \.df-time-block \.df-block-check\s*\{[^}]*width:\s*18px;[^}]*height:\s*18px;/);
    expect(appCss).toMatch(/\.mode-execute \.df-time-block \.df-block-check::before\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);
    expect(main).toContain('createPortal(<nav className={`df-mobile-dock df-mobile-dock--viewport');
    expect(main).toContain('</nav>, document.body)');
    expect(appCss).toMatch(/\.df-mobile-dock--viewport\s*\{[^}]*position:\s*fixed;[^}]*bottom:\s*0;/);
    expect(appCss).not.toContain("bottom: calc(10px + env(safe-area-inset-bottom));");
  });

  it("dismisses the AI plus menu outside and omits hardware sync", () => {
    expect(main).toContain('window.addEventListener("pointerdown", closeComposerMenu, true)');
    expect(main).not.toContain("同步硬件");
    expect(main).not.toContain("Sync hardware");
  });

  it("uses the settings home as the compact category switcher", () => {
    expect(main).not.toContain("df-settings-mobile-category");
    expect(main).toContain('className="df-settings-back-button"');
    expect(appCss).toContain("grid-template-rows: minmax(0, 1fr);");
    expect(appCss).toContain(".df-settings-shell.df-settings-detail-shell > .df-settings-rail {");
    expect(appCss).toContain("display: none;");
  });

  it("keeps desktop settings navigation beside the detail content", () => {
    expect(appCss).toMatch(/\.df-settings-detail-shell > \.df-settings-rail\s*\{[\s\S]*?grid-column:\s*1;/);
    expect(appCss).toMatch(/\.df-settings-detail-shell > \.df-settings-content\s*\{[\s\S]*?grid-column:\s*2;/);
  });

  it("opens settings details directly on landscape while retaining the compact home", () => {
    expect(main).toContain("compactLayout={compactLayout}");
    expect(main).toContain("useState(!initialSection && compactLayout)");
    expect(main).toContain("setSettingsHome(!initialSection && compactLayout)");
    expect(main).toContain('compactLayout && !settingsHome && back');
  });

  it("persists the AI sidebar preference when the panel closes and reopens", () => {
    expect(main).toContain('const AI_DOCKED_STORAGE_KEY = "navopath-ai-docked";');
    expect(main).toContain("const [aiDocked, setAiDocked] = useState(loadAiDockedPreference);");
    expect(main).toContain("localStorage.setItem(AI_DOCKED_STORAGE_KEY, String(aiDocked))");
    expect(main).not.toContain("cancelAi(); setAiDocked(false); setAiOpen(false);");
  });

  it("keeps 3-Day and Week on the Day view paper and hour-band rhythm", () => {
    expect(appCss).toContain(":is(.df-timeline-3day-top, .df-timeline-3day-allday, .df-timeline-3day-scroll)");
    expect(appCss).toMatch(/\.df-timeline-3day \.df-time-grid\s*\{[\s\S]*?background-color:\s*transparent;/);
    expect(appCss).toMatch(/:not\(\.theme-dark\).*?\.df-timeline-3day \.df-hour-lines-layer \.df-slot\.hour\s*\{[\s\S]*?border-top-color:\s*var\(--border-subtle\);/);
    expect(appCss).toContain("/* Multi-day views share the Day view's paper and hour-band rhythm. */");
  });

  it("keeps the shelf and timeline side by side on narrow landscape screens", () => {
    expect(main).toContain("const narrowSplitLayout = compactLayout && !portraitLayout && !productPresentation;");
    expect(appCss).toMatch(/\.df-execute\.shelf-timeline-split\s*\{[^}]*grid-template-columns:\s*minmax\(230px, 34%\) minmax\(0, 1fr\)/);
    expect(appCss).toContain("@media (min-width: 981px) and (orientation: landscape)");
  });

  it("keeps the dark landscape candidate column at the shared readable width", () => {
    expect(appCss).not.toContain("grid-template-columns: clamp(300px, 29vw, 390px)");
    expect(appCss).toContain("grid-template-columns: var(--df-candidate-width, clamp(400px, 32vw, 470px)) minmax(0, 1fr);");
  });

  it("keeps the landscape candidate list as the native vertical touch scroller", () => {
    expect(appCss).toContain("#root .df-app .df-candidate-list {");
    expect(appCss).toContain("touch-action: pan-y;");
    expect(appCss).toContain("overscroll-behavior-y: contain;");
    expect(appCss).toContain("#root .df-app .df-candidate-list .df-candidate-task-row {");
  });

  it("keeps the candidate panel height bounded and scrolls the list at desktop widths", () => {
    expect(appCss).toMatch(/\.df-candidate-panel\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?overflow:\s*hidden;/);
    expect(appCss).toMatch(/\.df-app \.df-candidate-list\s*\{[\s\S]*?flex:\s*1 1 0;[\s\S]*?min-height:\s*0;[\s\S]*?overflow-y:\s*auto;/);
  });

  it("aligns refresh and focus targets to the portrait viewport upper third", () => {
    const previewStart = main.indexOf("function startPlacementPreview");
    const previewEnd = main.indexOf("function confirmPlacementPreview", previewStart);

    expect(main).toContain("timelineInitialFocusCompleteRef");
    expect(main).toContain('window.matchMedia("(orientation: portrait)")');
    expect(main).toContain("window.innerHeight / 3 - containerTop");
    expect(main).toContain("targetTop - timelineFocusViewportOffset(container)");
    expect(main).toContain("alignAfterLayoutSettles");
    expect(main.slice(previewStart, previewEnd)).not.toContain("setPendingTimelineFocus");
    expect(main).toContain("preserveTimelineViewportOnNextDataChange();\n    applyCandidateTimeSettings");
    expect(main).toContain("focusTimeline: false");
  });

  it("keeps the now action beside All Day and animates the return in both orientations", () => {
    expect(main).toContain('{showBackToNow && <button className="df-back-to-now"');
    expect(main).toContain("回到现在");
    expect(main).toContain('source: "now", behavior: "smooth"');
    expect(main).toContain("nowReturnNavigationRef.current = true");
    expect(main).toContain('container.addEventListener("scrollend", finishReturn');
    expect(main).toContain("setVisibleTimelineDate(targetDate)");
    expect(main).toContain("setNowLineReturnPulse(true)");
    expect(main).toContain('is-return-highlighted');
    expect(appCss).toContain("@keyframes dfNowReturnPulse");
    expect(appCss).toContain("prefers-reduced-motion: reduce");
    expect(appCss).toContain("position: relative;\n    min-height: 44px;\n    padding: 0;");
  });


  it("mounts project task filters in the existing candidate header", () => {
    expect(main).toContain('filterAnchor={projectFilterAnchor}');
    expect(planning).toContain("createPortal(projectFilters, props.filterAnchor)");
    expect(planning).not.toContain("df-planning-sidebar");
    expect(appCss).toContain(".df-project-filter-anchor .df-filter-panel");
  });

  it("keeps candidate quick-add in the floating control and bounds task editing to the dynamic viewport", () => {
    expect(main).not.toContain("df-candidate-quick-add-top");
    expect(main).toContain('className="df-mobile-quick-add-fab"');
    expect(appCss).toContain("max-height: calc(var(--mobile-viewport-height, 100dvh) * .96);");
    expect(appCss).toContain("overflow-y: auto;");
  });

  it("awaits profile persistence and scrolls the profile with Settings home", () => {
    expect(main).toContain("onSaveProfile={async (patch) => { await saveSettings(patch); await flushPendingSettings({ urgent: true }); }}");
    expect(main).toContain('const compactToolbarBlocked = compactOverlayOpen || Boolean(workspacePanel);');
    expect(main).toContain('compactLayout && !compactOverlayOpen && (');
    expect(main).toContain('className="df-compact-execute-tabs" inert={compactLayout && compactToolbarBlocked}');
    expect(main).toContain('className="df-compact-calendar-tabs" inert={compactLayout && compactToolbarBlocked}');
    expect(appCss).toContain(".df-settings-shell:not(.df-settings-detail-shell)");
  });

  it("keeps candidate suggestions inside the dates visible in the current timeline view", () => {
    const choicesStart = main.indexOf("function findCandidatePlacementChoices");
    const choicesEnd = main.indexOf("function cancelPlacementPreview", choicesStart);
    const choicesSource = main.slice(choicesStart, choicesEnd);

    expect(choicesSource).toContain("visibleRange.slice(0, 7).flatMap");
    expect(choicesSource).toContain("findCandidatePlacement(task, date,");
    expect(choicesSource).not.toContain("fallbackRange");
    expect(main).toContain("if (date < localIsoDate(now)) return;");
    expect(main).toContain("dateRange: [date]");
    expect(main).toContain("if (wasPlacementArmedRef.current && !isPlacementArmed) setSchedulePanelOpen(false)");
    expect(main).toContain('timelineView === "month" ? timelineViewFocusRef.current : null');
    expect(main).toContain('...currentTimelineViewportFocus(), source: "schedule" as const');
    expect(main).toContain("setVisibleTimelineDate(viewportFocus.date);");
    expect(main).toContain('if (nextView !== "month") setPendingTimelineFocus(viewportFocus);');
  });

  it("uses the overdue scheduling action grid with a restrained reveal", () => {
    expect(main).toContain('df-candidate-schedule-panel is-overdue-actions');
    expect(main).toContain('term(lang, "incomplete")');
    expect(main).toContain('term(lang, "unschedule")');
    expect(main).toContain('lang === "zh" ? "显示到时间轴" : "Show in schedule"');
    expect(appCss).toContain("@keyframes dfCandidateScheduleReveal");
    expect(appCss).toMatch(/prefers-reduced-motion:[\s\S]*?\.df-candidate-schedule-panel[\s\S]*?animation:\s*none/);
    expect(appCss).toMatch(/\.df-candidate-schedule-more\s*\{[\s\S]*?width:\s*100%;[\s\S]*?justify-self:\s*stretch/);
    expect(main).not.toContain('<span className="df-project-group-count">{tasks.length}</span>');
  });

  it("keeps an overdue task's original unfinished time while previewing a suggestion", () => {
    expect(main).toContain("const overdueDisplayTime = returnedSchedule");
    expect(main).toContain("<span>{overdueDisplayTime}</span>");
    expect(main).not.toContain("isPlacementArmed && placementPreview ? `${formatCandidateDate(placementPreview.date, lang)}");
  });

  it("resolves the product mark from the Vite base path", () => {
    expect(main).toContain("const PRODUCT_ICON_SRC = `${import.meta.env.BASE_URL}navopath-icon.png`;");
    expect(main).toContain("const size = compact ? 32 : 36;");
    expect(main).toContain("<img src={PRODUCT_ICON_SRC} alt=\"\" width={size} height={size} />");
  });

  it("keeps candidate previews on their actual hour in the non-continuous timeline", () => {
    expect(main).toContain("const top = timeBlockTop(startTime, dayStartHour, hourHeight)");
    expect(main).toContain("...extraStyle, top: extraStyle?.top ?? top");
  });

  it("snaps the real task block into timeline slots instead of covering a white target preview", () => {
    expect(main).toContain("function SnappedTimelineDragBlock");
    expect(main).toContain("const timelineSnapActive = Boolean(draggedTask && (allDayDragDate || (hoverSlot && !drag?.outsideTimeline)));");
    expect(main).toContain("drag.pointer && draggedTask && !timelineSnapActive");
    expect(main).toContain("dragOverlayTask && drag?.source !== \"candidate\" && !timelineSnapActive");
    expect(main).not.toContain("draggingBlock conflict=");
  });

  it("keeps the task-prediction undo action readable after global button resets", () => {
    expect(main).toContain('<UndoButton onClick={() => { dismissToast(); toastAction.onClick(); }}>{toastAction.label}</UndoButton>');
    expect(main).toContain("{!dockFeedback && toastNotice}");
    expect(main).toContain('tree: ["项目树", "Tree"]');
    expect(readFileSync(resolve(__dirname, "components/FilterChoices.tsx"), "utf8")).toContain("tree: UiListTreeIcon");
    expect(planning).toMatch(/df-collapse-btn[^>]*aria-expanded=/);
    const executionCss = readFileSync(resolve(__dirname, "mobile-execution.css"), "utf8");
    expect(executionCss).toMatch(/\.df-toast\[data-portrait-task-feedback\]\s*\{[^}]*flex-direction:\s*row;/);
    expect(executionCss).toContain("inset-inline: calc(var(--mobile-fab-size) + 2 * var(--mobile-fab-edge))");
    expect(executionCss).toMatch(/\.df-toast\[data-portrait-task-feedback\]\s*\{[^}]*bottom:\s*var\(--mobile-fab-bottom\);[^}]*height:\s*var\(--mobile-fab-size\);/);
    expect(appCss).toMatch(/\.df-mobile-quick-add-fab,\s*\.df-mobile-execution-controls \.df-mobile-candidates-trigger\s*\{[^}]*bottom:\s*var\(--mobile-fab-bottom\)/);
    expect(executionCss).toMatch(/\.df-toast\[data-portrait-task-feedback\] > \.ui-button\s*\{[^}]*min-height:\s*44px;/);
    expect(executionCss).toMatch(/\.df-toast\[data-dock-task-feedback\]\s*\{[^}]*background:\s*var\(--task-bg\);/);
    expect(main).toContain("(candidateFeedback || toastAction?.undo)");
    expect(executionCss).toMatch(/\.df-toast\[data-portrait-task-feedback\]\s*\{[^}]*flex-wrap: nowrap;[^}]*box-shadow: none;/);
    expect(appCss).toContain("--task-heading-size: 13px");
    expect(appCss).toMatch(/\.df-drop-preview\.placement-preview > strong\s*\{[^}]*font:\s*var\(--task-heading-weight\) var\(--task-heading-size\)/);
    expect(appCss).toMatch(/\.df-toast\.df-toast-undo > \.ui-button\s*\{[^}]*pointer-events:\s*auto/);
    expect(main).toContain('lang === "zh" ? "撤销归属" : "Undo assignment"');
  });
});

describe("portrait timeline and Planning control contracts", () => {
  it("keeps task action buttons borderless and the project filter in the shelf header", () => {
    expect(planningCss).toMatch(/\.df-plan-task-node \.df-task-node-actions \.df-tree-icon-button\s*\{[^}]*border:\s*0;/);
    expect(appCss).toContain(".df-project-filter-anchor .df-filter-trigger");
    expect(appCss).toContain("width: 44px;");
  });
});


describe("compact side workspace", () => {
  it("keeps task editing within the visual viewport and ignores composing Escape", () => {
    const sheet = readFileSync(resolve(__dirname, "useSheetViewport.ts"), "utf8");
    const editor = readFileSync(resolve(__dirname, "EditDrawer.tsx"), "utf8");
    const primitives = readFileSync(resolve(__dirname, "components/UiPrimitives.tsx"), "utf8");
    expect(main).toContain('event.key !== "Escape" || event.isComposing || event.defaultPrevented');
    expect(editor).toContain("useSheetViewport(drawerRef");
    expect(sheet).toContain("observeAnchor([],");
    expect(sheet).toContain('active.scrollIntoView({ block: "nearest" })');
    expect(primitives).toContain('data-fit-visual-viewport={Boolean(overlayRef) || undefined}');
    expect(appCss).toMatch(/\.df-notes-editor-modal textarea\s*\{[^}]*min-height:\s*48px;[^}]*flex:\s*0 1 auto;/);
  });

  it("keeps floating actions clear of menus and reserves space for candidate checkboxes", () => {
    const styles = readFileSync(resolve(__dirname, "mobile-execution.css"), "utf8");
    expect(styles).toMatch(/body:has\(\.ui-narrow-menu-layer\) \.df-mobile-floating-actions\s*\{[^}]*visibility:\s*hidden;/);
    expect(styles).toMatch(/\.is-mobile-candidates \.df-task-card \.df-candidate-row\s*\{[^}]*grid-template-columns:\s*max\(44px,/);
    expect(styles).toMatch(/\.is-mobile-candidates \.df-task-card\.overdue \.df-candidate-row\s*\{[^}]*grid-template-columns:\s*max\(44px,/);
  });

  it("keeps the timeline live and does not close Tasks when candidate dragging begins", () => {
    const controls = readFileSync(resolve(__dirname, "components/MobileExecutionControls.tsx"), "utf8");
    const styles = readFileSync(resolve(__dirname, "mobile-execution.css"), "utf8");
    expect(main).toContain('const mobileExecution = (portraitLayout || dockMouseLayout) && !productPresentation;');
    expect(main).not.toContain('if (mobileExecution && candidateDrawerOpen) event.stopPropagation()');
    expect(main).not.toContain('df-mobile-candidate-backdrop');
    expect(main).toContain('const compactOverlayOpen = Boolean(quickAddOpen || drawerOpen || mobilePlacement);');
    expect(main).not.toContain('if (mobileExecution) closeCandidateDrawer();\n          setCompactExecuteView("schedule");');
    expect(controls).toContain('aria-expanded={drawerOpen}');
    expect(controls).toContain('onClick={drawerOpen ? onClose : onOpen}');
    expect(styles).toContain('translate: var(--side-workspace-offset) 0;');
    expect(styles).not.toContain('transform: translateY(100%)');
  });

  it("shares unified mobileExecution interaction contracts between Desktop Dock and portrait web", () => {
    const styles = readFileSync(resolve(__dirname, "mobile-execution.css"), "utf8");
    expect(main).toContain("const inlineTimelineDraft = !mobileExecution;");
    expect(main).toContain("const portraitReturn = mobileExecution && !candidateDrawerOpen");
    expect(main).toContain("portrait: mobileExecution,");
    expect(main).toContain("mouseOptimized={mobileExecution}");
    expect(main).not.toContain('workspaceLayout === "portrait"');
    expect(main).toContain("const finePointerClick = event.detail === 0 || (\"pointerType\" in event.nativeEvent && event.nativeEvent.pointerType === \"mouse\");");
    expect(main).toContain("if (!compactLayout || finePointerClick) { open(); return; }");
    expect(main).toContain("data-portrait-task-feedback={mobileExecution && !dockFeedback && (candidateFeedback || toastAction?.undo) || undefined}");
    expect(main).toContain("{mobileExecution && brandControl}");
    expect(main).toContain("onScroll={mobileExecution ? ({ currentTarget: list }) => {");
    expect(styles).not.toContain('[data-workspace-layout="portrait"]');
    expect(styles).toContain("#root .df-app[data-phone-execution]:has(.ui-context-root:not([data-motion-closing]))");
    expect(styles).toContain("#root .df-app[data-phone-execution]:has(.df-timeline-draft-sheet)");
    expect(styles).toContain("#root .df-app[data-phone-execution] .df-task-more.ui-icon-button");
    expect(styles).toContain("#root .df-app[data-phone-execution][data-return-peek] > .df-execute");
    expect(styles).not.toMatch(/\.is-desktop-docked\[data-phone-execution\] \.is-mobile-candidates/);
  });
});
