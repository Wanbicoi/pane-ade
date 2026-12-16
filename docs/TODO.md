# TODO

Personal backlog — things I want to improve later. This is not a task list for agents.

## Repo guardrails

- [ ] Add a CI check that `docs/gen/behavior-tree/` is up to date (regenerate and diff).
- [ ] Write a new `README.md` as a short pitch for the app (what it is, a screenshot, how to try it), not technical reference. The old technical README was removed; its config, theme and layout reference now lives in `docs/gen/` and `docs/`.

## Editor

- [ ] Route the editor's manual open form through `workbench.open` with a file target (or
  detect binary content) and guard save against binaries. Typing an image
  path into an editor pane currently shows mojibake, and saving after an
  edit writes the mangled text back over the file.

## Layout

- [ ] Make the arrange guide keyboard-reachable (RC-30). Its zones (gutters, slots, rings, tab-strip slots) take pointer input only, so a keyboard user cannot open or place a pane there; the `biome-ignore` comments in `ArrangeGuide.tsx`, `LayoutView.tsx` and `WorkspaceLayout.tsx` mark them. First step: make each zone focusable (arrows or Tab between zones, a visible focus ring, `Enter` opens the picker). Then a keyboard rearrange: pick a group, arrows and `Enter` to place it on a zone.

## Bar

- [ ] Show the active workspace name on the `search.workspaces` bar button (it is a static label now).
- [ ] Let a bar menu item open a pane with a config (the old `pane-menu` custom items, e.g. a terminal with custom `argv`). Menu items are commands only now.

## Paths

- [ ] Link Windows-style paths (`C:\Users\me\x.ts`, `C:/x.ts`) in pane text. `parseFileLink` rejects drive letters and backslashes, and the file-link pattern only matches `/` paths. On a WSL server this needs a `C:\` to `/mnt/c/` mapping and a way for the browser to learn the server host.
- [ ] Finish the native Windows server: server, terminal, junction links, paths (`wire-path.ts (./packages/kernel/core/src/wire-path.ts:1)`, UNC and drive case included), the whole test suite and the smoke run (PowerShell, `cmd.exe`, Git Bash, resize, non-ASCII, search) pass on a local Windows 11 (`native-windows.md (./docs/plans/native-windows.md:1)`). A Windows machine works as an SSH host (`ssh-windows-smoke.ts (./scripts/test/ssh-windows-smoke.ts:1)`); its search runs the helper's own ripgrep; not run on it: a real `claude` chat, a login shell of `cmd`, ARM. The browser terminal view was checked from a Chromium on WSL, not a Windows browser, and the compiled binary on Windows 11. Left: the workflow has not run on GitHub, the first start of a new `.exe` (a scan by Defender, 14 to 19 s, `search` can miss its 8 s window once), and about 40 tests that skip on `win32` for `sh`, `cat` and `sleep` and could run through `process.execPath`.
- [ ] Add `acp` and the `~/` form to the built-in default links (`LINKED_PANES` in `packages/apps/composition/src/server/config/links.ts`); a config with no `links` section links neither today.
- [ ] A file opened as `~/a` and as `/home/me/a` gets two editor panes, because `isSame` compares path strings.

## Distribution

- [ ] Finish the single binary (`single-binary.md (./docs/plans/single-binary.md:1)`): a CI workflow that builds and smoke-tests each target and attaches the files to a release, signing (macOS notarization, Windows), runs on macOS and on ARM, and types for `kysely` and the contracts in the config folder.

- [ ] When pane-ade goes public, add the GitHub workflows (none exist now): the Windows run (`bun test --isolate` and `windows-smoke.ts (./scripts/test/windows-smoke.ts:1)` on `windows-latest`), the release workflow (build, smoke and attach each target), code signing, the `docs/gen/behavior-tree/` up-to-date check, then the update command, install script, Homebrew and winget that depend on releases. Push `main` first.

- [ ] ARM builds, skipped for now: add the `windows-arm64` target to `binary.ts (./scripts/build/binary.ts:1)`, then run and smoke the macOS and ARM binaries (linux-arm64, darwin-arm64, windows-arm64) on real hardware.
- [ ] macOS and ARM stay untested: launchd autostart (plist only rendered), the darwin-x64 helper and binary (header check only), Codex download digests for darwin and Windows, the `windows-arm64` and `linux-arm64` targets. Run each on real hardware before claiming support.

- [ ] Publish the release binary to package managers: Homebrew (own tap first), AUR (`pane-ade-bin`), Nix (a flake first; Bun-compiled binaries link glibc, so NixOS needs `autoPatchelfHook`), WinGet (portable `.exe` manifest) and Scoop. Each downloads `pane-ade-<os>-<arch>` from a GitHub release, so it needs no node or bun. Before it: the release workflow verified in GitHub Actions with checksums, and a decision on code signing (macOS Gatekeeper, Windows SmartScreen).
- [ ] Let the server fetch the SSH helper for a host's platform instead of a hand-built `PANE_ADE_HOST_DIR` folder (`readHelperBuild (./packages/kernel/host/src/ssh.ts:162)`): download it from a release into the cache, with a size cap, a timeout and a checksum (the way `codex-program.ts (./packages/panes/acp/src/server/codex-program.ts:1)` does for Codex), then send it as now. A compiled exe has no helper today, so a Windows exe reaching a Linux host needs the folder copied by hand. Needs public release files and a checksum source (a release `SHA256SUMS` or a signature), because a binary cannot embed the digest of another platform's binary built after it. The helper must still carry no `claude` or `codex`. Option kept for later: the program serves as its own helper for a host of the same platform (a `host` command), which needs no download.

## Trust

- [ ] Add a trust model back to the viewer panes. Every viewer opens anything from anywhere now, so agent chat text (written by an agent, untrusted) renders through the shared `Markdown` in `@pane-ade/ui` like your own files:
  - A markdown link in agent text opens whatever address the agent wrote; it used to open only when a `links` pattern matched the whole address.
  - A remote image in agent text is fetched by the browser, so the agent can leak data or track reads; it used to show only its description.
  - Decide per source (own file, agent text, web page) which links and images may load, and where that rule lives (a prop on `Markdown`, or per pane).
  - `/api/file` serves any path to any viewer.

## ACP chat

- [ ] A Codex persistent shell (a `bash` tool call with a terminal) stays `in_progress` after the turn ends. The bundled `codex-acp` 2.10.0 (with `@openai/codex` 0.171.0) never sends a completion for it, so its row in an expanded activity block keeps a spinner, also after a reload. Reproduced by driving the adapter over stdio: `echo` and `sleep` calls complete, the persistent shell does not, and `session/prompt` still returns `end_turn`. The transcript has no notion of a turn ending, so a call's status can outlive its turn. Decide between reporting it upstream and giving the transcript an explicit state for "running when the turn ended"; overwriting `in_progress` with `completed` would hide a shell that is really still open.
- [ ] Thoughts show raw markdown (`**title**`): `MessageEntry` renders only the `agent` role through `AgentMarkdown`, and Codex writes its thoughts as markdown. Each thought is also its own one-line entry. Decide whether thoughts go through markdown, and whether runs of them fold like tool calls.
- [ ] Codex terminal calls never show the "show terminal" button: `terminalId` arrives but `paneId` is never set, so the row reads "Opening a terminal…" forever. Check whether the adapter's `exec-…` terminals are meant to map to a pane.

## Agents

- [ ] Upstream limitation: an ACP agent's background subagent is invisible to pane-ade. Claude Code via ACP reports its pane `done` about 20s after launching `sleep 120` in the background, with no sub-record, so the agents pane shows done while work runs; `partial` cannot apply. Cause: the subagent's launch tool completes at once, and the ACP report only tracks tool calls. Upstream: opencode #67598 (`subagent_update`, `https://github.com/anomalyco/opencode/issues/67598`) and the ACP Subagent Sessions RFD (`https://agentclientprotocol.com/rfds/subagents`), plus Claude Code #108877 and #99620. Revisit when an adapter advertises the `subagents` capability: map child sessions to sub-records in `packages/panes/acp/src/server/agent-report.ts`.
- [ ] The agents pane folds a duplicate report by app and title, a heuristic. Two different agents that share an app and title in one pane would merge. The real fix is one stable session id per agent, from the emitter or the agents service, so the fold keys on the id.

## Features

- [ ] Having a seperate /utils or /helpers in features/.../{server,client,shared} to expose their own features.
- [ ] Can feature server/client use built-in services/ui-components/helpers?

## Done

- [x] Empty the casts baseline and remove baseline support from `check:casts`.
- [x] Triage the theme-slot baseline: structural slots are exempt in `scripts/check/theme-slots.structural.ts`, and the rest are styled in both example themes. The baseline file is gone.
- [x] Replace the topbar entries with a `bar` pane in `features/bar` whose entries are command buttons and command menus (no entry registry, no embedded panes, no kernel bar vocabulary).
- [x] Add `bun run docs:check` to `verify`.
- [x] Annotate the CLI, services, and UI with `@unit` / `@call`.
- [x] Generate `docs/features-tree/`.
- [x] Add `@wanbicoi/cdoc@0.1.0` and `docs:check` / `docs:features` scripts.
- [x] Fix the cdoc skill file per the retro.
