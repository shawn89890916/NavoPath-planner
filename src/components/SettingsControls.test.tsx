import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingNotice, SettingSegments } from "./SettingsControls";

let renderer: ReactTestRenderer | undefined;
afterEach(async () => { if (renderer) await act(async () => renderer!.unmount()); renderer = undefined; vi.unstubAllGlobals(); });

describe("settings choice and feedback controls", () => {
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
