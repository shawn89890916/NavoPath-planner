import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const main = readFileSync(resolve(__dirname, "components/FilterChoices.tsx"), "utf8") + readFileSync(resolve(__dirname, "main.tsx"), "utf8") + readFileSync(resolve(__dirname, "EditDrawer.tsx"), "utf8") + readFileSync(resolve(__dirname, "SettingsPanel.tsx"), "utf8") + readFileSync(resolve(__dirname, "WorkspacePresentation.tsx"), "utf8") + readFileSync(resolve(__dirname, "AiPanel.tsx"), "utf8");
const primitives = readFileSync(resolve(__dirname, "ui-primitives.css"), "utf8");
const appCss = readFileSync(resolve(__dirname, "app.css"), "utf8");
const notificationCss = readFileSync(resolve(__dirname, "components/ProactiveNotificationCenter.css"), "utf8");

describe("shared option-list visual contract", () => {
  it("uses a complete neutral rounded selection instead of a partial underline", () => {
    expect(primitives).toContain(".ui-choice-list.ui-choice-list > .ui-choice-item:is(.active, [aria-current=\"page\"], [aria-selected=\"true\"], [aria-pressed=\"true\"])");
    expect(primitives).toContain("background: var(--ui-choice-selected);");
    expect(primitives).toContain("--ui-choice-radius: var(--np-action-radius);");
    expect(primitives.match(/border-radius: var\(--ui-choice-radius\);/g)).toHaveLength(2);
  });

  it("uses shared selection and popover controls for Settings and the shelf", () => {
    expect(main).toContain('className="df-settings-nav ui-choice-list ui-choice-list--motion-selection"');
    expect(main).not.toContain('className="df-settings-subtabs');
    expect(main).toContain("<ConnectionProviders");
    expect(main).toContain('className="df-shelf-view-menu"');
    expect(main).toContain('aria-pressed={selected === view.id}');
  });

  it("keeps light application surfaces on the timeline paper color", () => {
    expect(appCss).toContain('--surface-main: #F8F7F3;');
    expect(appCss).toContain('--timeline-paper: #F8F7F3;');
    expect(appCss).not.toContain('--surface-main: #FBF9FF;');
    expect(appCss).toMatch(/\.df-command-palette\s*\{[\s\S]*?background:\s*var\(--timeline-paper, var\(--surface-main\)\)/);
    expect(notificationCss).toContain("background: var(--timeline-paper, var(--surface-main));");
  });
});
