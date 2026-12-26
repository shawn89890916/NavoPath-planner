import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DeveloperApp } from "./DeveloperApp";
it.each([
  ["/", "Brand V1.0"],
  ["/icons", "ui.settings"],
  ["/components", "df-settings-toggle"],
  ["/css-studio", "data-navo-toolbar-item"],
  ["/docs", "Antigravity"],
])("renders %s", (path, expected) => {
  const html = renderToStaticMarkup(<DeveloperApp initialPath={path} />);
  expect(html).toContain(expected);
  if (path === "/components" || path === "/css-studio")
    expect(html).toContain('data-task-variant="candidate"');
  if (path === "/docs")
    for (const id of [
      "chatgpt",
      "claude",
      "claude-code",
      "cursor",
      "windsurf",
      "vscode",
      "antigravity",
      "codex",
      "claude-desktop",
      "troubleshooting",
    ])
      expect(html).toContain('id="' + id + '"');
});
