import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getDefaultSettings } from "../defaultSettings";
import { extensionService } from "../extensions/service";
import { AppearanceSettings } from "./AppearanceSettings";

describe("accent controls", () => {
  it.each([
    ["zh", "dark", "恢复默认"],
    ["en", "light", "Reset to default"],
  ] as const)("offers reset only for an override (%s, %s)", (lang, effectiveTheme, resetLabel) => {
    const render = (selectedAccent: string) =>
      renderToStaticMarkup(
        <AppearanceSettings
          lang={lang}
          settings={getDefaultSettings()}
          effectiveTheme={effectiveTheme}
          extensionSnapshot={extensionService.getSnapshot()}
          selectedAccent={selectedAccent}
          saveAccent={vi.fn()}
          onSave={vi.fn()}
        />,
      );
    const defaults = render("");
    expect(defaults).toContain('type="color"');
    expect(defaults).not.toContain(resetLabel);
    expect(render("#2563EB")).toContain(resetLabel);
  });
});
