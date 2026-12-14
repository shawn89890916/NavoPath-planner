import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("./main.tsx", import.meta.url), "utf8");
const panel = readFileSync(new URL("./components/HabitPanel.tsx", import.meta.url), "utf8");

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
});
