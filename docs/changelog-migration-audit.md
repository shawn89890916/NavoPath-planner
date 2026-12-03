# NavoPath Changelog Migration Audit (XIA-36)

This document records the source inventory, reconciliation decisions, deduplication rules, date/version attributions, and read-only archive status for migrating all historical release records into root [`CHANGELOG.md`](../CHANGELOG.md) under [NavoPath Changelog Standard 1.0](changelog-standard.md).

---

## 1. Audited Historical Sources

1. **`desktop-beta` root `CHANGELOG.md`** (commit `0a52779`, 5,108 lines, 2,051 raw bullet lines across 3 H1 sections):
   - `# NavoPath 更新日志` (`2026-12-02` .. `2026-09-28`)
   - `# NavoPath Changelog` (`2026-12-02` .. `2026-09-28` in English, followed by `2026-09-27` .. `2026-08-31` in Chinese)
   - Repeated `# NavoPath Changelog` (`2026-09-27` .. `2026-08-31` in English, interleaved Chinese/English `2026-08-30` .. `2026-07-02`, undated `## 本轮补充 / Current update`, `1.2.1` / `1.2.0`, and English-only `2026-07-01` .. `2026-06-18` repeated twice at the end)
2. **`origin/main` root `CHANGELOG.md`** (commit `095d913`, 3,855 lines):
   - Contained production `Web`, `Cloud`, `Plugin`, and `Integration` updates absent from `desktop-beta` (`2026-12-02` PR #103, `2026-11-27`, `2026-11-26`, `2026-11-25`, `2026-11-23`, `2026-11-21`, `2026-11-20`, `2026-11-16`, `2026-11-06`).
3. **Runtime 2 Plugin Archives (`plugin-previews/*/CHANGELOG.md` and `origin/plugin-v2-catalog:release-notes/*`)**:
   - `reading` (`2.0.0`, `2.0.1`, `2.1.0`, `2.1.1`) — note `2.1.1` was captured from tag `plugin-v2/reading/v2.1.1` and `plugin-v2-catalog/release-notes/reading-2.1.1.md`
   - `quick-capture` (`2.0.0`)
   - `daily-overview` (`2.0.0`)
   - `list` (`2.0.0`)
   - `kanban` (`2.0.0`)
   - `matrix` (`2.0.0`)
   - `schedule-templates` (`2.0.0`)
4. **Git Tags & GitHub Releases** (265 git tags including `v1.0.0` .. `v2.0.0-beta.21`, `navopath-sync-v1.0.2`, `plugin-v2/*`; 246 GitHub Releases including 57 with non-empty release bodies):
   - Used to verify exact `Asia/Shanghai` release dates (`v1.0.0` -> `2026-06-16`, `v1.2.0` -> `2026-06-21`, `v1.2.1` -> `2026-06-22`, `v1.5.0` -> `2026-11-02`, `v1.5.2-beta.1` / `v1.5.2-beta.2` -> `2026-11-03`, `navopath-sync-v1.0.2` -> `2026-11-25`, and all `plugin-v2/*` tags).
   - Recovered distinct user-visible desktop release records omitted from root `CHANGELOG.md`: `v1.0.0`, `v1.2.17` (JSON/CSV import), `v1.2.22` (local file loading & offline launch), and `v1.2.26` (task block color-fill & local JSON launch snapshots).
5. **Component Manifests (`community-plugins/*/manifest.json`, `integrations/*/manifest.json`, `integrations/navopath-plugin-api/package.json`)**:
   - Verified manifest IDs and versions (`navopath-obsidian-bridge` `1.1.1` on `2026-10-31`, `super-productivity-sync` `1.0.2`/`1.0.6`/`1.1.0`/`1.1.1`/`1.1.2`, `super-productivity-navopath` `1.0.2`/`1.1.2`, and the six `1.1.0` theme packs covered in `Desktop · 1.5.2 Beta 2` and `Desktop · 1.5.0`).

---

## 2. Migration Accounting & Transformations

- **Final migration-snapshot totals** at `97ea66a76503227bc83b0e5560fb914bdc0347cf`: **113 dates** (`2026-12-02` .. `2026-06-16`), **317 component blocks** (`Desktop`: 213, `Web`: 78, `Plugin`: 14, `Cloud`: 9, `Integration`: 3), **1,074 Chinese bullets == 1,074 English bullets** (exact 1:1 structural and semantic pairing). The earlier 1,072 figure undercounted two bullets; Beta 22–24 entries were added after this migration snapshot.
- **Heading & category normalization**:
  - Collapsed 3 H1 chapters into `# NavoPath 更新日志` and `# NavoPath Changelog`.
  - Split composite H2 titles (`## YYYY-MM-DD · summary · version`) into `## YYYY-MM-DD` and canonical `### <Component>[ · <Version>]`.
  - Normalized legacy categories (`新功能`, `Additions`, `New`, `Improvements`, `优化`, `Fixes`, `修复问题`, `Compatibility and safety`) into the 5 canonical categories (`新增 / Added`, `改进 / Improved`, `修复 / Fixed`, `安全与兼容性 / Security & Compatibility`, `弃用与迁移 / Deprecations & Migration`).
  - Flattened the 2 nested sub-bullets in `2026-09-26` into top-level bullets; removed horizontal rules (`---`) and non-entry promotional paragraphs (`Visit www.navopath.com...`).
  - Merged empty duplicate headers (`### 1.6.3 Beta 3`, `### 1.6.3 Beta 1` + `### 1.6.3 Beta` -> `Desktop · 1.6.3 Beta 1`) and corrected inverted date order (`2026-06-24` before `2026-06-23`).
- **Missing translations filled from source records (without inventing new claims)**:
  - `2026-11-04` (`Desktop · 1.6.2`): added missing English translation for the Windows Claude Desktop `npx` Bearer header fix.
  - `2026-09-07` (`Web`): added missing English translations for 9 existing Chinese bullets.
  - `2026-07-06` (`Web`), `2026-07-03` (`Web`), `2026-07-02` (`Web`), `2026-07-01` .. `2026-06-18`: added missing Chinese translations for 128 existing English bullets.
  - `2026-06-22` (`Desktop · 1.2.1`) and `2026-06-21` (`Desktop · 1.2.0`): added English translations grounded in the published `v1.2.1` and `v1.2.0` GitHub Releases.
  - `2026-06-16` (`Desktop · 1.0.0`): added bilingual entry from the `v1.0.0` GitHub Release.
- **Recovery of `## 本轮补充 / Current update` (46 bilingual items)**:
  - Traced every item via `git log -S` to its exact `Asia/Shanghai` commit date (`2026-08-23`, `2026-08-20`, `2026-08-13`, `2026-08-12`, `2026-08-11`, `2026-07-28`, `2026-07-27`, `2026-07-18`, `2026-07-15`).
  - 38 unique items were placed under their verified dates and components.
  - 1 item (`Reworked the main portrait mobile entry points...`) supplied the missing Chinese bullet and updated English text on `2026-08-13`.
  - 7 verbatim duplicates already present in `2026-07-18`, `2026-08-11`, and `2026-08-12` were removed as exact duplicates.
- **Verified duplicate removals**:
  - Removed the duplicate copy of `2026-07-01` .. `2026-06-18` (lines 4891–5109 of pre-migration `CHANGELOG.md`, verified byte-identical to lines 4650–4890).
  - Removed the duplicate copy of `2026-07-02 · Execute & Planning Redesign` (lines 4620–4649, identical to lines 4606–4619).
  - Merged the duplicate runtime-fallback bullet in `2026-06-25` (`Fixed the for-ever preview mode issue...` duplicating `Fixed the runtime fallback flag being persisted to localStorage...`).
- **Unverified historical version markers (`Version TBD` / `版本待核`)**:
  - `2026-10-13` bullet 1 (`Fixed the desktop build icon path...`): committed without a corresponding `v*` tag on `2026-10-13` (prior to `v1.4.2` on `2026-10-25`); marked explicitly as `### Desktop · 版本待核` / `### Desktop · Version TBD` rather than guessing a version.

---

## 3. Read-Only Archive Notice for Legacy Plugin Changelogs

The following files remain in the repository strictly as **historical migration archives / read-only references** and must **not** be edited for new releases:

- `plugin-previews/daily-overview/CHANGELOG.md`
- `plugin-previews/kanban/CHANGELOG.md`
- `plugin-previews/list/CHANGELOG.md`
- `plugin-previews/matrix/CHANGELOG.md`
- `plugin-previews/quick-capture/CHANGELOG.md`
- `plugin-previews/reading/CHANGELOG.md`
- `plugin-previews/schedule-templates/CHANGELOG.md`

All new plugin, theme, integration, desktop, web, and cloud entries are authored exclusively in root [`CHANGELOG.md`](../CHANGELOG.md). Once `XIA-39` completes, `plugin-release.yml` and `scripts/release-plugin-v2.mjs` extract Runtime 2 release notes from root `CHANGELOG.md` into immutable `plugin-v2-catalog/release-notes/<id>-<version>.md` artifacts.

## Main integration candidate

The production branch keeps its own 1.6.3 package metadata and deployment/release policies. After the original merge candidate was prepared, GitHub published Desktop Betas 24, 25, 27, 28, 29 and 30 with installer and beta update metadata. Their bilingual release notes were appended verbatim in the current date group. No entry was inferred for an unpublished build. No beta code, plugin workflow or production database changes are included.

### Main migration CI manifest

This manifest records the reviewed source and output snapshots for the one-time
`main` migration. The baseline is `095d913d31b6b4a85995fdcd3dde68c648c25f3c`;
the historical body is the root changelog in `633cd691298a5d169699752fb01038b508c5c473`,
unchanged except for the additive publish-verified entries documented above.
The complete audited output has 114 dates, 327 component blocks and 1,089 bullets in each language.
These totals describe the main integration candidate, not the earlier migration
snapshot in section 2. Digests use UTF-8 text with CRLF normalized to LF. A
changed source or output requires reviewing the migration again, not refreshing
a digest solely to pass CI. Once main uses the new format, ordinary history
protection applies instead of this one-time manifest.

```json changelog-migration-v1
{
  "legacySha256": "95a42669806bc02e931e2cc62b0dd10f87affad53e21c58c9d51d8f22a214087",
  "migratedSha256": "417deb4303f859bbb870be7ecd689b129d11d3bba7e6254d514da6edd19639c5"
}
```
