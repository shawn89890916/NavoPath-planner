import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("./main.tsx", import.meta.url), "utf8");
const panel = readFileSync(new URL("./components/HabitPanel.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("./app.css", import.meta.url), "utf8");
const presentation = readFileSync(new URL("./WorkspacePresentation.tsx", import.meta.url), "utf8");

describe("habit workspace overlay", () => {
  it("places overview, editor and drafts inside the shared overlay rather than the task canvas", () => {
    const overlay = workspace.slice(workspace.indexOf("const overlayPanelContent"), workspace.indexOf("const saveStatusText"));
    expect(overlay).toContain("<HabitPanelLazy");
    expect(workspace.match(/<HabitPanelLazy\b/g)).toHaveLength(1);
    expect(workspace).toContain("<WorkspaceOverlay panel={overlayPanelContent}");
    expect(panel).toContain("<RightUtilityPanel");
    expect(panel).not.toContain("df-utility-backdrop");
  });

  it("uses the same close action and save policy for Escape and the close button", () => {
    expect(workspace).toContain("habitPanelRef.current.close()");
    expect(panel).toContain("if (!creating) editorRef.current?.save()");
    expect(panel).toContain("useImperativeHandle(props.ref, () => ({ close }))");
    expect(panel).toContain("onClose={close}");
    const mobile = readFileSync(new URL("./components/MobileExecutionControls.tsx", import.meta.url), "utf8");
    expect(mobile).toContain(".df-workspace-overlay[data-state=open]");
  });

  it("keeps candidate resizing enabled when the task sidebar remains visible beside an overlay", () => {
    expect(css).not.toMatch(/\[data-overlay-panel-open\]\s*>\s*\.df-execute\s*>\s*\.df-candidate-panel\s+\.df-candidate-resize-zone\s*\{\s*pointer-events:\s*none;/);
    expect(css).toContain("--candidate-overlay-width: var(--df-candidate-overlay-width,");
    expect(workspace).toContain("if (productAiPresentation || compactLayout || candidatePanelCollapsed || candidatesFoldedForOverlay || (isOverlayPanelOpen && overlayFillsWorkspace) || event.button) return;");
    expect(workspace).toContain("if (!isOverlayPanelOpen) setOverlaySidebarWidth(null);");
  });

  it("repositions timeline resize handles and draft handles within the exposed area beside an overlay", () => {
    expect(presentation).toContain('"--block-left": typeof extraStyle?.left === "number" ? `${extraStyle.left}px` : "0px"');
    expect(workspace).toContain('timelinePanel.setAttribute("data-overlay-exposed", "true")');
    expect(workspace).toContain('timelinePanel.style.setProperty("--overlay-exposed-grid-width"');
    expect(css).toContain("#root .df-app[data-overlay-panel-open] #df-execute-timeline[data-overlay-exposed] .df-time-block .df-resize-dot");
    expect(css).toContain("#root .df-app[data-overlay-panel-open][data-inline-timeline-draft] #df-execute-timeline[data-overlay-exposed] .df-timeline-draft-handle");
  });

  it("lets the workspace overlay avoid timeline drags, planning drags, and active resizes", () => {
    expect(workspace).toContain("const overlayAvoidingInteraction = Boolean(");
    expect(workspace).toContain("activeDragItem ||");
    expect(workspace).toContain("drag ||");
    expect(workspace).toContain("planningDragging ||");
    expect(workspace).toContain("resizePreview ||");
    expect(workspace).toContain("resizingDragCreate ||");
    expect(workspace).toContain("<WorkspaceOverlay panel={overlayPanelContent} avoidingDrag={overlayAvoidingInteraction} />");
  });
});
