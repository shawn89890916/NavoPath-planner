import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingDisclosure, SettingNotice, SettingSegments } from "./SettingsControls";

let renderer: ReactTestRenderer | undefined;
afterEach(async () => { if (renderer) await act(async () => renderer!.unmount()); renderer = undefined; vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("settings choice and feedback controls", () => {
  it("uses native keyboard activation and preserves controlled and local expansion", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const toggle = vi.fn();
    const view = (open?: boolean) => <SettingDisclosure title="Fonts" anchor="fonts" open={open} onToggle={toggle}>Size</SettingDisclosure>;
    await act(async () => { renderer = create(view()); });
    const button = renderer!.root.findByType("button");
    const panel = renderer!.root.findByProps({ id: button.props["aria-controls"] });
    expect(button.props.type).toBe("button");
    expect(panel.props.inert).toBe(true);
    await act(async () => button.props.onClick());
    expect(button.props["aria-expanded"]).toBe(true);
    expect(panel.props.inert).toBe(false);
    await act(async () => button.props.onClick());
    expect(button.props["aria-expanded"]).toBe(false);
    await act(async () => renderer!.update(view(true)));
    await act(async () => button.props.onClick());
    expect(toggle.mock.calls).toEqual([[true], [false], [false]]);
    expect(button.props["aria-expanded"]).toBe(true);
  });

  it.each([true, false])("retains the alert until exit unless reduced=%s", async reduced => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    vi.stubGlobal("window", { matchMedia: () => ({ matches: reduced }), setTimeout, clearTimeout });
    await act(async () => { renderer = create(<SettingNotice error="Retry" />); });
    await act(async () => renderer!.update(<SettingNotice />));
    if (!reduced) {
      const alert = renderer!.root.findByProps({ role: "alert" });
      expect(alert.props["data-motion-closing"]).toBe(true);
      expect(alert.children).toEqual(["Retry"]);
      await act(async () => { vi.advanceTimersByTime(190); });
    }
    expect(renderer!.toJSON()).toBeNull();
  });

  it("presents named peer settings as a single selection with one tab stop", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const onChange = vi.fn();
    const options = [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }] as const;
    await act(async () => { renderer = create(<SettingSegments value="light" options={options} ariaLabel="Appearance" onChange={onChange} />); });
    const group = renderer!.root.findByProps({ role: "radiogroup" });
    const choices = group.findAllByProps({ role: "radio" });
    expect(group.props["aria-label"]).toBe("Appearance");
    expect(choices.map(choice => [choice.props["aria-checked"], choice.props.tabIndex])).toEqual([[true, 0], [false, -1]]);
    await act(async () => choices[0].props.onClick());
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => choices[1].props.onClick());
    expect(onChange).toHaveBeenCalledExactlyOnceWith("dark");
    await act(async () => renderer!.update(<SettingSegments value="light" options={options} disabled ariaLabel="Appearance" onChange={onChange} />));
    expect(renderer!.root.findAllByProps({ role: "radio" }).every(choice => choice.props.disabled)).toBe(true);
  });

  it("does not announce an empty state and prioritizes actionable errors", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    await act(async () => { renderer = create(<SettingNotice />); });
    expect(renderer!.toJSON()).toBeNull();
    await act(async () => renderer!.update(<SettingNotice status="Checking" error="Try again" />));
    expect(renderer!.root.findByProps({ role: "alert" }).children).toEqual(["Try again"]);
    expect(renderer!.root.findAllByProps({ role: "status" })).toHaveLength(0);
  });
});
