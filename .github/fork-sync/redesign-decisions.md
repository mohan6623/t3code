# Redesign channel: merge decisions

Read by `.github/workflows/fork-redesign-sync.yml`. Claude Code follows this file when a merge into
`custom/redesign` conflicts or breaks the build. Edit it when a decision changes.

Branch `custom/redesign` = fork `custom/usage-badge` + maria-rcks' redesign stack
(`upstream/maria/redesign/6-workspace-panes`). `custom/usage-badge` keeps the current look; this
branch is the second update channel. When a conflict is not covered below: **layout and look come
from the redesign; fork behaviour (features, fixes, settings) is carried onto the redesign's
structure.** Server, contracts and client-runtime conflicts are almost always a union of both sides.

Fork-only code is marked with a `Fork:` comment. Keep upstream's UI labels.

## Take the redesign (drop the fork's version)

- Composer collapse-on-scroll (the old "9013" composer and dock the fork kept by undoing upstream's
  composer redesign, commit c083e56ef8). Use the redesign composer.
- Files docked on the left (`fileExplorerSide` setting): upstream panes replace it. Drop the setting.
- Floating composer over a maximized panel: dropped. Maximized panel = upstream behaviour.
- Right panel as one drawer (ChatRightPanel, RightPanelSheet, ChatTerminalDrawers, terminal drawer):
  replaced by the redesign's split panes / tabs. Port the fork behaviours listed below into the new
  pane components where they still make sense.
- File explorer card, model picker layout, command card, PR action buttons, dock folding,
  full-width prompt, traits/effort controls, reconnect banner look, sidebar resize perf.
- Claude/Codex sign-in in Settings: upstream's flow. Terminal sign-in stays for Grok, Kiro, fx,
  Muse, OpenCode, Pi.

## Keep / port the fork's behaviour onto the redesign

- **Composer secondary row (tray):** model selector, effort and permission controls on the RIGHT;
  the usage-limit badge and the cache timer on the LEFT.
- **Usage badge** (with its draw-style setting) and **cache timer** in that left slot.
- **Context circle:** kept, with its on/off setting. Clicking it must still offer compact even when
  the composer has text.
- `effortDisplay` setting must exist (fork code uses it).
- **Provider mascot** walking the composer.
- **Tokens/sec**, live subagent token counts, subagent limit estimates (server ProviderEventIngestor
  and the UI that shows them).
- **Resources button** (CPU/RAM/disk per machine) — needs a home in the redesign's tab strip/header.
- **Background tasks:** upstream's dialog plus the fork's grouping and run times.
- **Peek sidebar** (collapsed sidebar opens on hover) and **thread details peek** on hover.
- **Side trees slide shut**, editable full-path files, terminal right-click copy/paste.
- **Multi-repo:** combine — upstream's diff repo picker and per-repo worktrees, plus the fork's
  per-repo rows in the thread details card and nested-repo scan / cloning when adding a project to
  another machine (files up to 5 MB, env files in ignored folders).
- **Sidebar environment filter**, name a thread on create.
- **Android device streaming** over WebRTC + quality picker.
- **Nightly art on custom themes**, Kiro usage, "No output yet.", ACP model refresh,
  legend-list wheel/scroll fixes, SSH timeouts.
- **Stop hook:** keep the pre-hook answer in view (server publishes the last reply as a final answer
  before the "Stop hook asked Claude to continue" notice).
- **Reconnect retry cap: 30 s** (`RETRY_MAX_DELAY_MS = 30_000` with its Fork comment).
- **Cite a selection:** Enter is the default key; tagging a selection with a note stays.

## Fork changes made on this branch

- **Question card:** remove the card's footer row ("Select one option." + Answer/Skip). Submit /
  Next / Previous go inline in the composer's send pill (`actionsInComposer` on
  `ComposerPendingUserInputPanel`, and ChatComposer always passes `pendingPrimaryAction` as
  `pendingAction`). Skip = the header's dismiss ✕.
- **Selection popup** (Cite / Ask in side chat): opens next to where the pointer was released
  (fork's old `resolveSelectionActionPosition` with the pointer + last selection rect), not at the
  message's left edge. Keep upstream's two buttons.
- **Reconnect banner:** the redesign's (countdown, diagnosis details, Connections button).

## Lines that differ from custom/usage-badge on purpose

- `packages/shared/src/cliRelease.ts`: `CLI_RELEASE_REPOSITORY = "mohan6623/t3code-redesign"`. Redesign
  builds publish to that repository, so SSH hosts and self-updates download their CLI from there.
  Never take custom/usage-badge's value here.

## Both apps share one T3 home

The redesign app installs beside the main app and opens the same data, one app at a time,
so either app must continue where the other left off.

- Keep `keepUnknownSettings` in the server settings writer (`apps/server/src/serverSettings.ts`)
  and the desktop client settings writer (`apps/desktop/src/settings/DesktopClientSettings.ts`).
  Without it, a save deletes the settings only the other app knows.
- Never add a database migration that custom/usage-badge does not have. The sync only takes the
  upstream redesign stack once custom/usage-badge has the upstream code it sits on; if maria's
  stack itself adds a migration, stop and say so instead of merging it.

## Build rules the merge must pass

- The redesign's lint rules (`t3code/no-raw-type-classes`, `no-raw-surface`, `no-styled-raw-controls`,
  `no-dot-separated-text`, debt ceilings in lint-ceilings.json) apply to fork code too. Convert fork UI
  to text-{role} classes, surface-* tokens, rounded-{card,row,item,control,badge,kbd,pane} and
  components/ui primitives. Never raise a ceiling or disable a rule.
- Translations: run `vp run i18n:generate` in apps/web after source changes; `vp run i18n:check` must pass.

## Files one side deleted (rerere cannot settle these)

- Delete on this branch (the redesign replaced them): `BranchToolbarEnvModeSelector.tsx`,
  `BranchToolbarEnvironmentSelector.tsx`, `RightPanelSheet.tsx`, `chat/ChatRightPanel.tsx`,
  `chat/ChatTerminalDrawers.tsx`, `chat/ChatFilesDock.tsx`, `chat/ComposerModelStrip.tsx`,
  `chat/useComposerFocusState.ts`, `chat/useComposerActionRow.ts`, `chat/composerScrollGesture.ts`,
  `chat/MaximizedComposerControls.tsx` (all under apps/web/src/components). Port any new fork
  behaviour in them to the redesign's pane and composer components instead.
- Keep on this branch (the redesign composer needs them): `chat/ComposerModelEffort.tsx` (+ its
  browser test), `chat/EffortGlyph.tsx` (+ test), `chat/ComposerPermissionsSection.browser.test.tsx`,
  `chat/CompactComposerControlsMenu.tsx`, `chat/composerProviderState.tsx`,
  `chat/composerControlsOwnership.ts` (+ test).
