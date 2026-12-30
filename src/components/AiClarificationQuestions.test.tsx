import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import AiClarificationQuestions from "./AiClarificationQuestions";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const singleClarification = [
  { id: "slot", question: "Where should Mock3 go?", options: ["Clear slot", "Move to 16:30"] },
];

const clarifications = [
  { id: "goal", question: "What should be planned?", options: ["Study", "Exercise"] },
  { id: "length", question: "How long?", options: ["30 minutes", "60 minutes"] },
];

function render(items = clarifications, onSubmit: (message: string) => void | Promise<unknown> = vi.fn(), props: Partial<{ disabled: boolean; onDismiss: () => void }> = {}) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<AiClarificationQuestions clarifications={items} lang="en" onSubmit={onSubmit} {...props} />);
  });
  return tree;
}

function optionByLabel(tree: ReactTestRenderer, label: string) {
  return tree.root.findAllByProps({ role: "option" }).find((node) => node.findAllByType("span").some((span) => span.children.includes(label)));
}

describe("AiClarificationQuestions", () => {
  it("submits single-question clarification in one click", () => {
    const onSubmit = vi.fn();
    const tree = render(singleClarification, onSubmit);
    act(() => { optionByLabel(tree, "Clear slot")?.props.onClick(); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toBe("Where should Mock3 go?\nClear slot");
  });

  it("steps through multiple questions and submits once after the last answer", () => {
    const onSubmit = vi.fn();
    const tree = render(clarifications, onSubmit);
    expect(tree.root.findByProps({ className: "df-ai-clarification-step" }).children.join("")).toBe("1 / 2");
    act(() => { optionByLabel(tree, "Study")?.props.onClick(); });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ className: "df-ai-clarification-step" }).children.join("")).toBe("2 / 2");
    const input = tree.root.findByType("input");
    act(() => { input.props.onChange({ target: { value: "45 minutes" } }); });
    act(() => { tree.root.findByType("form").props.onSubmit({ preventDefault: () => {} }); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toContain("What should be planned?\nStudy");
    expect(onSubmit.mock.calls[0][0]).toContain("How long?\n45 minutes");
  });

  it("locks controls when submission is pending and recovers when rejected", async () => {
    let resolve!: (value: false) => void;
    const onSubmit = vi.fn(() => new Promise<false>((done) => { resolve = done; }));
    const tree = render(singleClarification, onSubmit);
    act(() => { optionByLabel(tree, "Clear slot")?.props.onClick(); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(tree.root.findAllByProps({ role: "option" }).every((node) => node.props.disabled)).toBe(true);
    await act(async () => { resolve(false); });
    expect(tree.root.findAllByProps({ role: "option" }).every((node) => !node.props.disabled)).toBe(true);
  });

  it("does not allow submission when disabled and supports dismiss button", () => {
    const onSubmit = vi.fn();
    const onDismiss = vi.fn();
    const tree = render(singleClarification, onSubmit, { disabled: true, onDismiss });
    act(() => { optionByLabel(tree, "Clear slot")?.props.onClick(); });
    expect(onSubmit).not.toHaveBeenCalled();
    act(() => { tree.root.findByProps({ className: "df-ai-clarification-dismiss" }).props.onClick(); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
