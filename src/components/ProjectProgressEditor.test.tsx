import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import type { Project, Task } from "../types";
import { ProjectEditorTasks } from "./ProjectProgressEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stamp = "2026-12-21T00:00:00.000Z";
const project: Project = {
  id: "proj-1",
  title: "Launch",
  category: "project",
  color: "#4a7c59",
  notes: "",
  completed: false,
  createdAt: stamp,
  updatedAt: stamp,
};
const otherProject: Project = {
  ...project,
  id: "proj-2",
  title: "Docs",
  color: "#336699",
};
const openTask: Task = {
  id: "task-open",
  title: "Write release notes",
  dueDate: "2026-12-22",
  category: "project",
  priority: "high",
  notes: "",
  goalId: "",
  projectId: project.id,
  estimatedHours: 1,
  completed: false,
  createdAt: stamp,
  updatedAt: stamp,
};
const doneTask: Task = {
  ...openTask,
  id: "task-done",
  title: "Ship beta 7",
  completed: true,
};

function textOf(renderer: ReactTestRenderer) {
  return JSON.stringify(renderer.toJSON());
}

describe("ProjectEditorTasks", () => {
  it("defaults to showing unfinished tasks using TaskBlock styling and toggles completed tasks", () => {
    const onToggle = vi.fn();
    const onMove = vi.fn();
    const onAdd = vi.fn();
    const onOpenTask = vi.fn();
    let renderer!: ReactTestRenderer;

    act(() => {
      renderer = create(
        <ProjectEditorTasks
          project={project}
          projects={[project, otherProject]}
          tasks={[openTask, doneTask]}
          lang="zh"
          onToggle={onToggle}
          onMove={onMove}
          onAdd={onAdd}
          onOpenTask={onOpenTask}
        />,
      );
    });

    // Only unfinished task is shown by default.
    expect(textOf(renderer)).toContain("Write release notes");
    expect(textOf(renderer)).not.toContain("Ship beta 7");

    const filterBtn = renderer.root.find((node) => node.type === "button" && node.props["aria-pressed"] === true);
    expect(filterBtn.children.join("")).toContain("1/2");

    // Task renders with canonical TaskBlock candidate calm styling and project accent color.
    const block = renderer.root.find((node) =>
      node.type === "article"
      && node.props["data-task-variant"] === "candidate"
      && node.props["data-task-appearance"] === "calm",
    );
    expect(block.props.className).toContain("df-task-block");
    expect(block.props.style["--task-project-color"]).toContain("#4a7c59");
    expect(block.findAll((node) => typeof node.props.className === "string" && node.props.className.includes("df-task-block-row")).length).toBeGreaterThan(0);
    expect(block.findAll((node) => typeof node.props.className === "string" && node.props.className.includes("df-task-block-content")).length).toBeGreaterThan(0);

    const stopPropagation = vi.fn();

    // Checkbox toggles completion without opening the task editor.
    const checkbox = block.find((node) =>
      node.type === "button"
      && typeof node.props.className === "string"
      && node.props.className.includes("df-task-block-check"),
    );
    act(() => {
      checkbox.props.onClick({ stopPropagation });
    });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith("task-open");
    expect(onOpenTask).not.toHaveBeenCalled();

    // Move select changes project without opening the task editor.
    const moveSelect = block.find((node) =>
      node.type === "select"
      && typeof node.props.className === "string"
      && node.props.className.includes("df-project-editor-task-move"),
    );
    act(() => {
      moveSelect.props.onChange({ currentTarget: { value: "proj-2" } });
    });
    expect(onMove).toHaveBeenCalledWith("task-open", "proj-2");
    expect(onOpenTask).not.toHaveBeenCalled();

    // Clicking the card itself opens the task editor.
    act(() => {
      block.props.onClick();
    });
    expect(onOpenTask).toHaveBeenCalledWith(openTask);

    // Toggling the filter reveals completed tasks.
    act(() => {
      filterBtn.props.onClick();
    });
    expect(filterBtn.props["aria-pressed"]).toBe(false);
    expect(textOf(renderer)).toContain("Ship beta 7");
  });
});
