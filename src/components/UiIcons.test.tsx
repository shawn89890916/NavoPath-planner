import { afterEach, describe, expect, it } from "vitest";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { UiSettingsIcon } from "./UiIcons";
import { UiIcon } from "./UiIconRegistry";
import { WorkspaceIcon } from "../workspaceIcons";
import { Mark } from "./ConnectionCatalog";
import { clearActiveIconPack, setActiveIconPack } from "../icons/iconPackStore";
import { parseSanitizedSvgPrimitives } from "../icons/svgSanitize";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  clearActiveIconPack();
});

function findSvg(tree: ReactTestRenderer, iconId: string) {
  return tree.root.find((node) => node.type === "svg" && node.props["data-navo-icon"] === iconId);
}

describe("unified icon registry components", () => {
  it("renders semantic data-navo-icon attributes, switches to theme overrides and monochrome brand marks, and restores defaults", () => {
    const customCircle = parseSanitizedSvgPrimitives(`<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>`)!;
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <>
          <UiSettingsIcon />
          <UiIcon name="pause" />
          <WorkspaceIcon icon="home" />
          <Mark id="todoist">Todoist</Mark>
        </>,
      );
    });

    const settingsBefore = findSvg(tree, "ui.settings");
    expect(settingsBefore.props.className).toContain("np-icon");
    expect(settingsBefore.props.style.strokeWidth).toBe("var(--np-icon-stroke-width, 1.8)");

    const pauseBefore = findSvg(tree, "ui.pause");
    expect(pauseBefore.props.className).toContain("np-icon");
    expect(pauseBefore.props.className).toContain("lucide lucide-pause");
    expect(pauseBefore.findAllByType("path").length).toBeGreaterThan(0);

    const workspaceBefore = findSvg(tree, "workspace.home");
    expect(workspaceBefore.props.className).toContain("np-icon");

    const markBefore = findSvg(tree, "connection.todoist");
    expect(markBefore.props.className).toContain("np-connection-icon");
    expect(markBefore.findByType("path").props.fill).toBe("#E44332");

    act(() => {
      setActiveIconPack({
        owner: "mono-theme",
        brandMarks: "monochrome",
        overrides: {
          "ui.settings": customCircle,
          "ui.pause": customCircle,
          "workspace.home": customCircle,
        },
      });
    });

    expect(findSvg(tree, "ui.settings").findAllByProps({ r: "9" })).toHaveLength(1);
    expect(findSvg(tree, "ui.pause").findAllByType("circle")).toHaveLength(1);
    expect(findSvg(tree, "workspace.home").findAllByType("circle")).toHaveLength(1);
    expect(findSvg(tree, "connection.todoist").findByType("path").props.fill).toBe("currentColor");

    act(() => {
      clearActiveIconPack();
    });

    expect(findSvg(tree, "ui.settings").findAllByProps({ r: "9" })).toHaveLength(0);
    expect(findSvg(tree, "ui.settings").findAllByType("path").length).toBeGreaterThan(0);
    expect(findSvg(tree, "ui.pause").findAllByType("circle")).toHaveLength(0);
    expect(findSvg(tree, "ui.pause").findAllByType("path").length).toBeGreaterThan(0);
    expect(findSvg(tree, "workspace.home").findAllByType("circle")).toHaveLength(0);
    expect(findSvg(tree, "connection.todoist").findByType("path").props.fill).toBe("#E44332");

    act(() => tree.unmount());
  });
});
