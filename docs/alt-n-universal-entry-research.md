# NavoPath `Alt+N` Universal Command & Voice Entry — 100-Skill × 100-Product Blueprint

> **Design goal**: Make `Alt+N` a single, zero-friction universal entry across Desktop and Web:
> - **Hold `Alt+N` (≥260ms)**: Instant voice push-to-talk floating pill → speak naturally → release → executes immediately with a visual receipt card, 1-click Undo, and inline follow-up.
> - **Short-press `Alt+N` (<260ms)**: Page-adaptive editorial command bar inheriting active NavoPath theme tokens (`NavoPathStyle.md` Warm Editorial Paper & Zero-Tint Neutral Charcoal + community themes + custom accents) → type anything → instant local skill (<30ms) or direct context-rich AI execution with Markdown + visual receipt cards + inline follow-up.

---

## 1. 100-Skill Taxonomy (10 Operational Domains)

Synthesized from `skills.sh`, Anthropic Agent Skills, Raycast Extensions, Linear, Todoist Ramble, Apple Shortcuts, and MCP tool catalogs.

| Domain | # | Core Skills | NavoPath Mapping |
| --- | --: | --- | --- |
| **D1 Instant Capture & Brain Dump** | 12 | Quick task create, scheduled task create, multi-task brain dump, quick note, voice memo → tasks, attachment → schedule, project-tagged capture, priority capture, due-date capture, engagement/completed work log, inbox triage, duplicate detection | Layer 1: `/task`, `/note`, `/habit` · Layer 2: `task.create`, `note.create`, `import_schedule_item` · Layer 3: Task Receipt Card |
| **D2 Time-Blocking & Schedule Manipulation** | 14 | Schedule task on 15-min grid, unschedule to candidate list, move/reschedule slot, extend/shorten duration, find free slots, auto-plan day, fill gap between classes, batch shift day, resolve slot conflict, move task to Planning, set planned date, log historical engagement block, swap two slots, respect external ICS busy time | Layer 1: `智能排程今天` · Layer 2: `find_free_slots`, `task.schedule`, `task.unschedule`, `task.update`, auto conflict-repair loop · Layer 3: Time Range Chip (`HH:MM–HH:MM`) |
| **D3 Task Lifecycle & Decomposition** | 12 | Complete task, reopen task, edit title/notes/priority/category, assign project, add subtasks, decompose complex task into ordered steps, merge/deduplicate, archive task, delete task, batch complete, batch reschedule, recurring task creation | Layer 1: `完成 <task>`, exact match · Layer 2: `task.complete`, `task.update`, `task.append_subtasks`, `task.archive`, `task.delete` · Layer 3: Subtask Preview & Diff Confirm Card |
| **D4 Timetable & Course Management** | 10 | Query today/week classes, add recurring class, edit class time/room, delete class, skip single session, reschedule single session (makeup), mark holiday range, clear holiday, weekday day-swap (调休), rename/recolor/hide timetable group | Layer 2: `list_timetable`, `course.*`, `timetable.*` (exact minute times supported, not restricted to 15-min grid) · Layer 3: Course Receipt Card |
| **D5 Focus, Timer & Execution Flow** | 10 | Start timer on focused task, start timer on named task, chain create-task + start-timer, pause timer, resume timer, check elapsed timer status, jump to current time ("now"), start focus block right now, log completed focus duration, switch active task focus | Layer 1: `/timer`, `/pause`, `暂停计时`, `开始专注` · Layer 2: `timer.start` (supports `fromCommandId`), `timer.pause`, `get_timer_status`, `app.ui_action(jump_now)` · Layer 3: Timer Status Badge |
| **D6 Workspace Navigation & View Control** | 10 | Open Execute view, open Planning workspace, switch Daily/3-Day/Weekly/Monthly view, jump to today/tomorrow/yesterday/specific date, open Settings (specific category), open AI panel, open Plugins market, open Activity history, open Shortcuts overlay, jump to specific task/project | Layer 1: `/plan`, `/today`, `/week`, `/month`, `/settings`, `/plugins`, `/ai`, `/now`, bilingual phrase match · Layer 2: `app.navigate` (`mode`, `view`, `date`, `settingsCategory`, `openPanel`, `taskId`, `projectId`) · Layer 3: Click-to-Jump Receipt |
| **D7 Habits, Projects & Knowledge** | 10 | Create habit, check in habit today/date, undo check-in, update habit schedule, archive habit, create project, complete/archive project, search notes, create/update durable AI memory, manage schedule templates | Layer 1: `/habit`, `打卡 <habit>` · Layer 2: `habit.*`, `project.*`, `note.*`, `memory.*`, `template.*` · Layer 3: Project Color Dot & Habit Check-in Chip |
| **D8 Intelligence, Briefs & Analytics** | 10 | Morning brief, evening review, daily free-time audit, workload summary, metrics breakdown, deadline risk scan, project progress query, cross-calendar conflict check, external integration toggle, preference-aware scheduling advice | Layer 1: Contextual starter chips · Layer 2: `workspace_overview`, `list_calendar`, `find_free_slots`, `get_metrics`, `list_integrations`, `integration.update` · Layer 3: Formatted GFM Markdown (headings, lists, tables, bold, code) |
| **D9 Voice Disfluency & Context Resolution** | 6 | Filler-word stripping (嗯/那个/然后), inline self-correction ("三点不对改四点半" → 16:30), compound utterance decomposition, pronoun resolution ("它/刚才那个/继续"), bilingual domain STT prompting, short-answer continuation merging | STT: Whisper/OpenRouter NavoPath domain prompt · Layer 2: `globalAgentPrompt` disfluency rules + Live Ambient Snapshot on Round 1 + Inline Follow-Up conversation continuity |
| **D10 Trust, Undo & Recovery Loop** | 6 | Optimistic execute-first for reversible writes, 1-click Undo (local + 24h server), deterministic single confirm card for destructive/bulk/integration actions, hard forbidden wall for credentials & `aiSafetyLevel`, automatic self-repair on off-grid time / `SCHEDULE_CONFLICT` with injected free slots, graceful fallback when mic/STT/global hotkey unavailable | Layer 2: `classifyAgentCommands` (≤12 creates, ≤8 non-destructive updates, cosmetic settings & recurring create auto; credentials forbidden), `commandBatchRepairs` up to 2 with live `find_free_slots` · Layer 3: Undo pill, structured confirm rows, inline keyboard shortcuts (`Enter`/`Esc`/`1-3`) |

Total: **12 + 14 + 12 + 10 + 10 + 10 + 10 + 10 + 6 + 6 = 100 Skills**.

---

## 2. 100 Comparable Products Benchmark (5 Categories × 20)

### C1 — OS Launchers & Universal Command Bars (20)
Raycast, Raycast AI, Alfred, Spotlight, LaunchBar, Quicksilver, PowerToys Run, PowerToys Command Palette, Flow Launcher, Ueli, Albert, Wox, Listary, Keypirinha, Launchy, Commander One, PopClip, BetterTouchTool, Keyboard Maestro, Monarch.

**Extracted patterns**: Sub-30ms local fast-path before LLM; `/` and keyword triggers; live keyboard-navigable result list (`↑↓`/`↵`/`Tab`/`Esc`); single elevated floating surface matching host OS light/dark theme; never force users to click before typing.

### C2 — Voice-First & Push-to-Talk AI Tools (20)
Wispr Flow, Superwhisper, MacWhisper, Aqua Voice, Spokenly, VoiceInk, Otter.ai, AudioPen, Voicenotes, TalkTastic, Willow Voice, Ramble (Todoist), Cleft, Oasis, Letterly, Wave AI, Plaud, Limitless, Whisper Typing, Dictation (Apple/Windows).

**Extracted patterns**: Hold-to-talk with physical release as the commit boundary (`keydown → speak → keyup`); subtle floating pill with real-time waveform & tabular elapsed time; graceful short-tap fallback to typing; disfluency & self-correction cleaning; domain vocabulary hints in STT prompts.

### C3 — Task, Calendar & Time-Blocking Apps (20)
Akiflow, Sunsama, Motion, Amie, Cron/Notion Calendar, Fantastical, Todoist, TickTick, Things 3, OmniFocus, Morgen, Reclaim.ai, Clockwise, Skedpal, Routine, Vimcal, Woven/BusyCal, Structured, Sorted³, Timepage.

**Extracted patterns**: Global capture (`Alt+N` / `Cmd+K`); natural-language dates/times/durations; instant conflict awareness against classes & external calendars; explicit "find free slot" scheduling; clean visual time chips (`14:00–15:30`) with click-to-jump.

### C4 — AI Workspaces & Coding Command Surfaces (20)
Linear, Notion AI, Cursor (`Cmd+K`), Windsurf, GitHub Copilot Chat, Zed Assistant, Arc Command Bar, Dia, Superhuman, Slack AI, Obsidian Smart Connections, Craft AI, Capacities, Tana, Reflect, Mem, Readwise Reader, Height, Shortcut, Figma AI Actions.

**Extracted patterns**: Zero-nag optimistic execution on reversible writes; ambient active-page & selected-item context injected on Round 1; rich Markdown output (tables, lists, headings, code) instead of plain text dumps; structured action receipt cards with inline Undo; immediate follow-up input in the same thread.

### C5 — Agent Skill & Tooling Platforms (20)
Anthropic Agent Skills, `skills.sh`, Model Context Protocol (MCP), OpenAI Actions/Responses Tools, Gemini Function Calling, Vercel AI SDK UI, LangGraph, CrewAI, n8n AI Agent, Zapier Agents, Gumloop, Relay.app, Make AI, Dify, Coze, Apple App Intents, Google Assistant Routines, Raycast Extensions, Linear Agents, Devin/SWE-Agent command UX.

**Extracted patterns**: Clear separation between deterministic Skills (workflows/fast-paths) and atomic Tools (mutations with inverse commands); deterministic client-rendered confirmation/receipt cards (never raw model HTML); risk-tiered execution (`auto` / `confirm` / `forbidden`); atomic batch repair before failing back to the user.

---

## 3. 10 Universal Laws Applied to NavoPath `Alt+N`

1. **Dual-Modality Single Gesture**: Hold `Alt+N` (≥260ms) = voice pill; Short-press `Alt+N` (<260ms) = typing command bar. Releasing the typing bar with `Alt+N` again toggles cleanly.
2. **Local Fast-Path + Deep Agent Path**: Unambiguous navigation, theme, timer, view, language, slash commands, and exact habit/task actions execute locally in `<30ms` with zero network latency; everything complex or conversational goes straight to the full Agent.
3. **Execute-First, Undo-Always**: Reversible actions (single or moderate batches up to 12 creates / 8 non-destructive updates, recurring creates, cosmetic settings, navigation, timer) run immediately with 1-click Undo. Only destructive actions (`delete`, `archive`), bulk overwrites, external integrations, and structural settings show one deterministic confirm card; credentials remain strictly forbidden.
4. **Ambient Sight on Round 1**: Every request carries live workspace state (`page`, `currentViewDate`, `timelineView`, `focusTask`, `timerStatus`, active projects, today's scheduled tasks + expanded courses + external busy blocks, top open tasks, active habits) so the AI acts immediately without wasting read turns or asking redundant questions.
5. **Rich Action Vocabulary & Chaining**: Add `find_free_slots`, `app.ui_action`, expanded `app.navigate`, and chained `create` + `timer.start` (`fromCommandId`) so compound utterances finish in one round.
6. **Automatic Conflict Self-Repair**: When a target slot hits `SCHEDULE_CONFLICT` or an off-grid time, compute exact conflict-free 15-minute windows and let the agent re-plan automatically before surfacing any error.
7. **Editorial Page Visual Parity**: Both Web (`VoiceQuickHud`) and Electron (`voice-hud.html`) inherit live NavoPath CSS custom properties (`--surface-raised`, `--surface-card`, `--surface-tint`, `--text-main`, `--text-muted`, `--text-faint`, `--border-subtle`, `--border-soft`, `--accent-active`, `--accent-on`, `--navo-coral`, `--color-success`, `--danger-ink`, `--paper-sans`, `--paper-mono`, `--paper-float-shadow`, `--corner-shape`) matching `NavoPathStyle.md` Warm Editorial Paper & Zero-Tint Neutral Charcoal (plus community themes & custom accents).
8. **Deterministic Receipt Cards + Rich Markdown + Inline Follow-Up**: Show structured action receipt cards (entity label, human title, monospace schedule chip, project color dot, click-to-jump), formatted Markdown bodies (headings, bold, lists, code, tables), and a persistent inline follow-up bar (text + mic) in the same conversation.
9. **Bulletproof Hold-vs-Tap State Machine & Fallbacks**: Guard against OS key repeat, dropped releases, missing mic, missing STT, and occupied global hotkeys (falling back seamlessly to in-app listener when Electron global registration fails).
10. **Strict Bundle & Performance Hygiene**: Keep all new command/skill/bridge code strictly lazy-loaded so the initial app script budget remains well under 267 KB and zero `!important` rules are added.
