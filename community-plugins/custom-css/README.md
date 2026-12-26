# Custom CSS · 自定义 CSS

Customize NavoPath appearance and layout with live CSS snippets, built-in presets, semantic selector quick-insert, and anti-lockout safeguards.

使用实时 CSS 片段、内置预设、语义选择器快捷插入与防锁死安全机制自由定制 NavoPath 外观与布局。

## Features / 功能

- **Cloud or device scope / 云同步或仅本机**：Snippets default to account-synced storage (`cloud`) and can be switched per snippet to device-only storage (`device`).
- **Presets & selectors / 预设与选择器**：Five light/dark-compatible presets plus one-click insertion for stable `data-navo-region`, `data-navo-toolbar-item`, `data-navo-icon`, and `NavoPathStyle.md` tokens.
- **Anti-lockout safeguards / 防锁死护栏**：
  - Unsafe non-HTTPS `@import` rules are stripped before injection.
  - Brace and comment balance diagnostics update live as you edit.
  - Rules that hide or disable pointer events on root shell containers (`html`, `body`, `#root`, `.df-app`, `.df-header`, `[data-navo-region="toolbar"]`, `[data-navo-region="workspace"]`) trigger a 10-second confirmation trial and automatically revert if unconfirmed.
  - Emergency shortcut: `Ctrl+Alt+Shift+C` (`Cmd+Option+Shift+C` on macOS) or the launcher right-click menu disables all snippets immediately.
  - Host Safe Mode suspends plugin execution and removes all injected styles.
