import { describe, expect, it } from "vitest";
import fs from "node:fs";

const main = fs.readFileSync(new URL("./settings/AiSettings.tsx", import.meta.url), "utf8");
const provider = fs.readFileSync(new URL("./components/AiProviderSettings.tsx", import.meta.url), "utf8");
const controls = fs.readFileSync(new URL("./components/SettingsControls.tsx", import.meta.url), "utf8");
const settingsCss = fs.readFileSync(new URL("./components/SettingsControls.css", import.meta.url), "utf8");

describe("AI provider settings layout", () => {
  it("uses the shared stacked row and a landscape field grid", () => {
    expect(main).toContain('<SettingSection anchor="ai-provider"');
    expect(provider).toContain('layout="stacked" anchor="api-credentials"');
    expect(controls).toContain('layout?: "default" | "stacked" | "actions";');
    expect(settingsCss).toContain(".df-settings-row.df-settings-row--stacked");
    expect(settingsCss).toMatch(/\.df-settings-row--stacked \.df-ai-provider-grid\s*\{[\s\S]*?grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/);
  });

  it("reserves a trailing plugin control independently of wrapping actions", () => {
    expect(controls).toContain("trailing?: ReactNode;");
    expect(controls).toContain('className="df-settings-row-trailing"');
    expect(settingsCss).toContain(".df-settings-row--actions");
    expect(settingsCss).toMatch(/\.df-settings-row-trailing\s*\{[^}]*grid-column:\s*3/);
  });

  it("shows GLM without the old Zhipu label", () => {
    expect(provider).toContain('zhipu: "GLM"');
    expect(provider).not.toContain('"Zhipu GLM"');
    expect(provider).not.toContain("智谱 GLM");
  });
});
