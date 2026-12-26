import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SplitReview from "./SplitReview";

let renderer: ReactTestRenderer;
const proposal = { workspaceId: "default", taskId: "t", expected_revision: 7, idempotency_key: "review-key",
  subtasks: [{ title: "A" }, { title: "B", parentIndex: 0 }, { title: "C" }] };
const submit = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  submit.mockReset();
  act(() => { renderer = create(<SplitReview owner="owner" workspaceId="default" taskId="t" zh={false} submit={submit} />); });
});
afterEach(() => {
  act(() => renderer.unmount());
  vi.unstubAllGlobals();
});
const button = (label: string) => renderer.root.findAllByType("button").find(b => b.children.includes(label))!;
function preview(input = proposal) {
  act(() => renderer.root.findByType("textarea").props.onChange({ target: { value: JSON.stringify(input) } }));
  act(() => button("Preview").props.onClick());
}

it("previews edits, excludes whole branches and submits once, then undoes by receipt", async () => {
  preview();
  const checks = () => renderer.root.findAllByProps({ type: "checkbox" });
  act(() => checks()[0].props.onChange({ target: { checked: false } }));
  expect(checks()[1].props.checked).toBe(false);
  for (const [label, value] of [["Minutes", "42"], ["Title", "Edited"], ["Notes", "Draft"]]) {
    act(() => renderer.root.findAllByProps({ "aria-label": label })[2].props.onChange({ target: { value } }));
  }
  expect(renderer.root.findByType("p").children.join("")).toContain("Add 1 · 42 min");
  expect(submit).not.toHaveBeenCalled();
  submit.mockResolvedValueOnce({ changeSetId: "receipt" }).mockResolvedValueOnce({ undone: true });
  await act(async () => button("Add selected").props.onClick());
  expect(submit.mock.calls[0][0].subtasks[2]).toMatchObject({ title: "Edited", notes: "Draft", estimateMinutes: 42 });
  expect(submit.mock.calls[0][0].subtasks[0].selected).toBe(false);
  await act(async () => button("Undo split").props.onClick());
  expect(submit).toHaveBeenLastCalledWith({ workspaceId: "default", changeSetId: "receipt" });
  expect(renderer.root.findByProps({ role: "status" }).children).toContain("Split undone");
});

it("remaps child indices on reorder and keeps the proposal on conflict", async () => {
  preview();
  act(() => button("Move up").props.onClick());
  submit.mockRejectedValueOnce(new Error("PROFILE_REVISION_CONFLICT"));
  await act(async () => button("Add selected").props.onClick());
  expect(submit.mock.calls[0][0].subtasks).toMatchObject([{ title: "C" }, { title: "A" }, { title: "B", parentIndex: 1 }]);
  expect(renderer.root.findByProps({ role: "status" }).children.join("")).toContain("Workspace changed");
  expect(button("Back")).toBeDefined();
});

it("blocks foreign or malformed proposals and empty selections", () => {
  for (const patch of [{ workspaceId: "other" }, { taskId: "other" }, { subtasks: [{ title: "loop", parentIndex: 0 }] }]) {
    preview({ ...proposal, ...patch });
    expect(button("Add selected")).toBeUndefined();
  }
  preview();
  for (const index of [0, 2]) act(() => renderer.root.findAllByProps({ type: "checkbox" })[index].props.onChange({ target: { checked: false } }));
  expect(button("Add selected").props.disabled).toBe(true);
  expect(submit).not.toHaveBeenCalled();
});
