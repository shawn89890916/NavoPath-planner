# NavoPath Changelog Standard 1.0

This document defines the unified, bilingual, verifiable changelog standard for all NavoPath components and release channels. All contributors and repository agents must follow this specification when adding, auditing, validating, rendering, or publishing user-facing release notes.

---

## 1. Single Canonical Source

1. **Root `CHANGELOG.md` is the sole human- and agent-maintained source of truth** for user-visible changes across the entire NavoPath product.
2. Every active release branch (`main`, `desktop-beta`, and any release candidate branch) maintains the complete unified product history snapshot in `CHANGELOG.md`.
3. **Other changelog files and release notes are either read-only archives or generated outputs**:
   - `plugin-previews/<id>/CHANGELOG.md`: **Read-only historical migration source / archive only.** Do not add new entries here and do not treat it as an independent source of truth. Once historical migration (`XIA-36`) and release automation (`XIA-39`) are complete, Runtime 2 plugin release notes are extracted from root `CHANGELOG.md`.
   - `plugin-v2-catalog` `release-notes/<id>-<version>.md`: **Immutable generated artifact** created by the plugin release pipeline. Never edit it by hand.
   - **GitHub Release descriptions** (Desktop stable and Beta): **Generated artifact** extracted from root `CHANGELOG.md` for the corresponding tag and version.
   - **Web / Cloud continuous deployments** (Cloudflare Pages, Supabase migrations/functions, MCP Worker): Record user-visible changes in root `CHANGELOG.md` (and surface them in GitHub Actions summaries and `/changelog`). Never create fabricated GitHub Releases or fake version numbers for versionless deployments.

---

## 2. Component Scope and Naming

Every user-visible change across NavoPath belongs to one of the six canonical component namespaces. Component identifiers in H3 headings use standardized English tokens across both language sections so validators, `/changelog`, and release extractors can match entries deterministically.

| Component Type | H3 Heading Format | Version Source | Examples |
| --- | --- | --- | --- |
| **Desktop** | `### Desktop · <DisplayVersion>` | `package.json` `version` & git tag `v<version>` | `### Desktop · 2.0.0 Beta 20`, `### Desktop · 1.6.3` |
| **Web** | `### Web` | Versionless continuous deployment | `### Web` |
| **Cloud** | `### Cloud` | Versionless backend deployment | `### Cloud` |
| **Plugin** | `### Plugin · <plugin-id> · <version>` | `manifest.json` `id` & `version` (and `plugin-v2/<id>/v<version>` tag for Runtime 2) | `### Plugin · reading · 2.1.1`, `### Plugin · class-timetable · 1.0.3` |
| **Theme** | `### Theme · <theme-id> · <version>` | `manifest.json` `id` & `version` (`kind: "theme"`) | `### Theme · sage · 1.1.0`, `### Theme · graphite · 1.1.0` |
| **Integration** | `### Integration · <integration-id> · <version>` or `### Integration · <integration-id>` | `manifest.json` / `package.json` `version` when present; omit version if unversioned | `### Integration · super-productivity-navopath · 1.1.2`, `### Integration · navopath-obsidian-bridge · 1.1.1` |

### Component Rules

1. **Desktop (`Desktop · <DisplayVersion>`)**:
   - Covers Electron desktop shell, installer/updater, Dock, tray, local native runtime, and shared Core/UI changes shipped as part of a Desktop release (`vX.Y.Z` or `vX.Y.Z-beta.N`).
   - Display version mapping:
     - Stable `X.Y.Z` (tag `vX.Y.Z`) -> `### Desktop · X.Y.Z`
     - Beta `X.Y.Z-beta.N` (tag `vX.Y.Z-beta.N`) -> `### Desktop · X.Y.Z Beta N`
   - Every Desktop release tag must have a matching `### Desktop · <DisplayVersion>` block in both Chinese and English sections.
2. **Web (`Web`)**:
   - Covers Cloudflare Pages web app, PWA, mobile/portrait web UI, landing/product/changelog pages, and Core UI changes deployed directly to the web production site (`main`) without a Desktop release tag.
   - Never invent a version number for continuous Web deployments.
3. **Cloud (`Cloud`)**:
   - Covers Supabase database migrations and Edge Functions (`ai-assistant`, `external-calendar`, `extension-download`), `mcp-worker`, sync gateway, and proactive assistant backend changes visible to users.
   - Never invent a version number for continuous Cloud deployments.
4. **Plugin (`Plugin · <plugin-id> · <version>`)**:
   - Covers official and community plugins in `community-plugins/<id>` (Runtime 1) and `plugin-previews/<id>` (Runtime 2).
   - `<plugin-id>` must match the exact lowercase kebab-case `id` in `manifest.json` (e.g., `reading`, `daily-overview`, `list`, `kanban`, `matrix`, `quick-capture`, `schedule-templates`, `super-productivity-sync`, `class-timetable`, `weather`, `pomodoro`, `habits`, `metrics`, `navo-ai`, `desktop-widget`, `engagement`, `flowtime`, `countdown`, `cloud-drive-sync`).
   - `<version>` must match the real `manifest.json` version (and for Runtime 2 standalone releases, the `plugin-v2/<id>/v<version>` tag).
5. **Theme (`Theme · <theme-id> · <version>`)**:
   - Covers theme packs (`kind === "theme"` in `community-plugins/<id>/manifest.json`, e.g., `graphite`, `linen`, `minimal`, `ocean`, `sage`, `typewriter`).
   - `<theme-id>` and `<version>` must match `manifest.json`.
6. **Integration (`Integration · <integration-id>[ · <version>]`)**:
   - Covers external companion plugins, bridges, and published SDK contracts under `integrations/<dir>` (e.g., `super-productivity-navopath`, `navopath-obsidian-bridge`, `navopath-plugin-api`, `navopath-openai-plugin`).
   - Use the real `manifest.json` / `package.json` version when one exists; omit the version when the integration has no independent release version.
7. **Unverified legacy versions**:
   - Only during historical migration (`XIA-36`), if an older record's exact version genuinely cannot be confirmed from git history, manifests, or tags, mark it explicitly as `版本待核` (Chinese section) / `Version TBD` (English section) — for example, `### Desktop · 版本待核` / `### Desktop · Version TBD`. New entries must never use `Version TBD`.

---

## 3. Document Hierarchy and Structure

`CHANGELOG.md` uses a strict 4-level Markdown heading hierarchy:

```text
H1  Language partition  (# NavoPath 更新日志  /  # NavoPath Changelog)
  H2  Date              (## YYYY-MM-DD)
    H3  Component       (### <Component>[ · <Version>])
      H4  Category      (#### <Canonical Category>)
        - Bullet        (- User-visible change)
```

### Structural Rules

1. **H1 Language Partitions (exact count = 2)**:
   - The file must contain `# NavoPath 更新日志` first, followed by `# NavoPath Changelog`.
   - Do not repeat `# NavoPath 更新日志` or `# NavoPath Changelog` anywhere else in the file.
   - Mixed-language sections (such as `## 本轮补充 / Current update`) are prohibited in canonical format.
2. **H2 Dates**:
   - Format: `## YYYY-MM-DD` using the `Asia/Shanghai` (UTC+8) local calendar date.
   - Dates within each language section must be strictly descending (newest first) with no duplicate date headings in the same language section.
   - Both language sections must contain the exact same set and order of H2 dates.
   - `## 日期待核` (ZH) / `## Date TBD` (EN) may appear only once at the very bottom of each language section for genuinely undated legacy historical items audited in `XIA-36`. New entries must always carry a real `YYYY-MM-DD` date.
3. **H3 Component / Version**:
   - Must match one of the canonical patterns in Section 2 (`Desktop · <DisplayVersion>`, `Web`, `Cloud`, `Plugin · <id> · <version>`, `Theme · <id> · <version>`, `Integration · <id>[ · <version>]`).
   - Do not place bullets directly under `## YYYY-MM-DD` without an H3 component heading.
   - Do not place category names (`#### 新增` / `#### Added`) at H3 level.
   - Within the same date, avoid duplicate H3 headings; merge bullets for the same `(date, component/version)` under a single H3 block.
   - Both language sections must mirror the exact same set of H3 headings for each date.
4. **H4 Fixed Categories**:
   Only the five canonical category pairs below are allowed, in this fixed order within an H3 block:

| Order | Chinese (`# NavoPath 更新日志`) | English (`# NavoPath Changelog`) | Meaning |
| --- | --- | --- | --- |
| 1 | `#### 新增` | `#### Added` | New user-facing features, capabilities, plugins, integrations, or settings |
| 2 | `#### 改进` | `#### Improved` | Enhancements to existing features, UX, accessibility, clarity, or performance |
| 3 | `#### 修复` | `#### Fixed` | Bug fixes, crash fixes, sync/data-integrity repairs, visual regressions |
| 4 | `#### 安全与兼容性` | `#### Security & Compatibility` | Security fixes, permission/auth changes, platform/runtime requirements, `minAppVersion` bumps |
| 5 | `#### 弃用与迁移` | `#### Deprecations & Migration` | Deprecated features, removed workflows, breaking changes, required user migration steps |

   - **Omit empty categories.** Never leave an H4 heading without at least one bullet.
   - **No synonym headings.** Do not use `Improvements`, `Fixes`, `Additions`, `新功能`, `优化`, `修复问题`, `本次补充`, or similar variants.
   - For every `(date, H3)`, the Chinese and English sections must contain the exact mirrored H4 categories and matching bullets.

5. **Bullets (`- `)**:
   - Use top-level `- ` bullets (avoid multi-level nested lists in new entries; keep each bullet self-contained so 1:1 bilingual checking and release-note extraction stay clean).
   - No duplicate bullets within the same `(date, H3, H4)` block.
   - Chinese and English bullets must be semantically mirrored: same facts, scope, version references, and user actions, without inventing details in one language that are absent from the other.

---

## 4. User-Visible Writing Standard

### What to Write

Write for NavoPath users, describing:
1. **What changed**: the concrete user-visible capability, fix, or behavior change.
2. **Who or what scenario is affected**: e.g., Desktop Dock mode, portrait layout, Reading WeRead import, Super Productivity sync, Settings > Data & Backup.
3. **User impact and required action** (when applicable): e.g., opt-in toggle, re-authentication, compatibility requirement (`minAppVersion`), or migration behavior.

Use NavoPath's canonical product terminology defined in [`docs/terminology.md`](terminology.md) (`Planning / 规划`, `Execute / 执行`, `Tasks / 任务`, `Schedule / 安排`, `Timeline / 时间轴`, `Done / 已完成`, `Complete / 完成`, `Incomplete / 未完成`, `Apply / 应用`, `Unschedule / 取消安排`, `Delete / 删除`, `Navo AI`, `AI Agent / AI 助理`).

### Forbidden Content (Writing Prohibitions)

Never include any of the following in `CHANGELOG.md`:
- Internal refactors, code structure notes, file paths (e.g., `src/ChangelogPage.tsx`), component/symbol/CSS names, or internal test/script names.
- Shell commands, build steps, lint/typecheck runs, or agent exploration steps.
- Intermediate CI failures, reverted WIP attempts, or PR/Linear issue housekeeping that produced no user-visible change.
- Unverified behaviors, speculative benefits, or future promises not yet shipped in the target commit/tag.
- Fabricated version numbers for unversioned `Web` or `Cloud` deployments.
- Duplicate bullets on the same date and component — when refining an entry on the current date, merge overlapping bullets into concise, complete statements.

### Non-User-Visible Changes

Purely internal changes (tests-only PRs, CI/tooling scripts, documentation updates, or internal refactors with no observable behavior change) do **not** require a user-facing `CHANGELOG.md` entry. Do not pad `CHANGELOG.md` with internal engineering notes just to satisfy a check.

### In-App Update Highlights (≤ 20 Tokens per Point)

For every new Desktop release after `2.2.3-beta.53`, each highlight point shown in the in-app update notice (the top 3 bullets per language extracted from `### Desktop · <DisplayVersion>`, prioritized by `Security & Compatibility`, `Added`, `Fixed`, then `Improved` round-robin) must stay at **20 tokens or fewer** (`MAX_HIGHLIGHT_TOKENS = 20`).

- **Token counting rule** (deterministic, after stripping Markdown links, images, HTML tags, URLs, emphasis markers, and control characters):
  - Each CJK character (`Han`, `Hiragana`, `Katakana`, `Hangul`) counts as 1 token.
  - Each ASCII word or number sequence (`[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)?`) counts as 1 token.
  - Each remaining non-whitespace punctuation or symbol counts as 1 token.
- **Enforcement**:
  - `node scripts/changelog-maintain.mjs --check` rejects any Desktop release `> 2.2.3-beta.53` whose top 3 Chinese or English in-app highlights exceed 20 tokens.
  - `electron/update-highlights.cjs` enforces the same 20-token hard cap when writing release manifests (`latest.yml` / `beta.yml`) and displaying installed highlights at runtime, truncating on clean token boundaries with `…` if ever given longer input.
- **Examples**:
  - ZH (`12` tokens): `优化 AI 对话框布局与对比度。`
  - EN (`7` tokens): `Simplified AI dialog layout and contrast.`

---

## 5. Complete Format Example

```markdown
# NavoPath 更新日志

## 2026-12-03

### Desktop · 2.0.0 Beta 21

#### 新增

- 在「设置 > 数据与备份」中支持手动导出包含任务与习惯记录的本地快照。

#### 改进

- 压缩侧栏任务列表行距，使相同窗口高度下可同时浏览更多待安排任务。

#### 修复

- 修复从扩展工作区拖拽任务到时间轴后偶发不保存时长的问题。

### Plugin · reading · 2.1.2

#### 修复

- 修复微信读书书架翻页筛选时偶发丢失已选导入目标的问题。

### Theme · sage · 1.1.0

#### 改进

- 调整深色模式下的时间轴分割线对比度，保持文字与标记清晰可读。

### Web

#### 修复

- 修复更新日志页面在窄屏设备上切换语言后目录未同步滚动的问题。

### Cloud

#### 安全与兼容性

- 收紧外部日历同步令牌的校验边界，无效凭据将提示重新授权而非静默失败。

### Integration · super-productivity-navopath · 1.1.2

#### 改进

- 结合版本号校验跳过无变更的全量同步轮询，降低后台同步流量消耗。

# NavoPath Changelog

## 2026-12-03

### Desktop · 2.0.0 Beta 21

#### Added

- Added manual snapshot export for tasks and habits in Settings > Data & Backup.

#### Improved

- Compacted task list row spacing in the side workspace so more unscheduled tasks remain visible at once.

#### Fixed

- Fixed an issue where dragging a task from the side workspace onto the timeline could occasionally drop its duration.

### Plugin · reading · 2.1.2

#### Fixed

- Fixed an issue in the WeRead shelf where changing pages while filtering could clear selected import targets.

### Theme · sage · 1.1.0

#### Improved

- Adjusted timeline divider contrast in dark mode to keep labels and markers legible.

### Web

#### Fixed

- Fixed the changelog page table of contents failing to reset scroll position after switching language on narrow screens.

### Cloud

#### Security & Compatibility

- Tightened external calendar token validation so expired credentials prompt for re-authorization instead of failing silently.

### Integration · super-productivity-navopath · 1.1.2

#### Improved

- Added revision checks to skip unchanged full-sync polls and reduce background sync traffic.
```

---

## 6. Version Mapping and Release Automation Contract

| Release Object | Git Tag / Trigger | Version Source | CHANGELOG H3 Key | Generated Output |
| --- | --- | --- | --- | --- |
| Desktop Stable | `vX.Y.Z` | `package.json` `version` (`X.Y.Z`) | `### Desktop · X.Y.Z` | GitHub Release body via `desktop-release.yml` |
| Desktop Beta | `vX.Y.Z-beta.N` | `package.json` `version` (`X.Y.Z-beta.N`) | `### Desktop · X.Y.Z Beta N` | GitHub Prerelease body via `desktop-release.yml` |
| Runtime 2 Plugin | `plugin-v2/<id>/v<version>` | `plugin-previews/<id>/manifest.json` | `### Plugin · <id> · <version>` | `plugin-v2-catalog/release-notes/<id>-<version>.md` |
| Runtime 1 / Community Plugin | `community-plugins/<id>` update | `community-plugins/<id>/manifest.json` | `### Plugin · <id> · <version>` | Product `/changelog` + extension workflow check |
| Theme Pack | `community-plugins/<id>` (`kind: "theme"`) | `community-plugins/<id>/manifest.json` | `### Theme · <id> · <version>` | Product `/changelog` + extension workflow check |
| Integration | `integrations/<id>` update | `integrations/<id>/manifest.json` or `package.json` | `### Integration · <id>[ · <version>]` | Product `/changelog` + integration check |
| Web Deployment | `main` deploy (`deploy.yml`) | None (continuous) | `### Web` | Actions job summary + `/changelog` |
| Cloud Deployment | `main` deploy (`deploy.yml`) | None (continuous) | `### Cloud` | Actions job summary + `/changelog` |

### Release Safety Rules (Fail-Closed)

1. **Missing entry blocks release**: If `CHANGELOG.md` lacks a matching `(component, version)` entry for a Desktop or Runtime 2 Plugin tag, the release workflow must fail before creating or publishing any Release or catalog pointer.
2. **Bilingual mismatch blocks release**: Missing or mismatched Chinese/English sections for the target entry must block the release.
3. **Immutability**: Never overwrite an existing git tag, GitHub Release, release asset, or published plugin package/release-note artifact.
4. **No manual duplicate notes**: Release descriptions are extracted automatically from root `CHANGELOG.md`.

---

## 7. Historical Migration and History Protection Rules

1. **Migration Mapping (for XIA-36)**:
   - Legacy H2 titles (`## YYYY-MM-DD · <summary> · <version>`) split into H2 `## YYYY-MM-DD` and canonical H3 (`### Desktop · ...`, `### Web`, etc.).
   - Legacy H3 version-only headings (`### 2.0.0 Beta 20`, `### 1.7.0 Beta 150 · 本地预览`) normalize to `### Desktop · <DisplayVersion>` (preserving any distinct non-desktop items under their true component).
   - Legacy category synonyms map strictly to the 5 fixed categories:
     - `新功能` / `Additions` -> `新增` / `Added`
     - `优化` / `Improvements` -> `改进` / `Improved`
     - `修复问题` / `Fixes` -> `修复` / `Fixed`
   - Repeated `# NavoPath Changelog` mixed-language archives and `## 本轮补充 / Current update` blocks merge into the single `# NavoPath 更新日志` and `# NavoPath Changelog` partitions by date.
   - `plugin-previews/<id>/CHANGELOG.md` and `plugin-v2-catalog/release-notes/` entries migrate into root `CHANGELOG.md` under `### Plugin · <id> · <version>`.
   - **Fact preservation**: Every independent user-visible fact from `main`, `desktop-beta`, and plugin archives must be preserved. Merge bullets only when verifiable evidence shows they are semantic duplicates of the same component, version, and change. Never guess unknown dates or versions (`日期待核` / `Date TBD`, `版本待核` / `Version TBD`).
2. **History Protection (Post-Migration)**:
   - Dates strictly earlier than the current local date (`YYYY-MM-DD < today`) are immutable under normal day-to-day validation (`node scripts/changelog-maintain.mjs --check`).
   - Selective **additive** synchronization of missing historical entries from the sibling branch (`main` <-> `desktop-beta`) is permitted via auditable CHANGELOG-only PR / cherry-pick, provided existing entries are not silently altered.
   - Any explicit correction to an existing historical record (e.g., repairing mojibake, correcting a verified version/date attribution, or filling a missing translation from verified source records) requires a verifiable source reference (commit, tag, PR, or Release) and dedicated review — never a silent rewrite.
3. **Cross-Branch Discipline**:
   - `main` and `desktop-beta` remain independent release branches. Never perform a whole-branch merge solely to sync `CHANGELOG.md`; transfer only `CHANGELOG.md` and shared standard/tooling updates selectively while preserving each branch's release policy and code state.
