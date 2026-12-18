# Single binary

Status: steps 1 to 4 built on branch `worktree-single-binary`, 2026-12-14. Records the decisions
and what is left; current behavior is in [tooling.md](../tooling.md#single-binary),
[services.md](../architecture/services.md) and [loader.md](../loader.md). A spike
(`worktree-binary-spike`, not merged) showed it was feasible; this is the clean rebuild.

## Goal

One executable per platform runs pane-ade on a machine with no repo, no Bun and no
`node_modules`: the server, the client, the built-in panes, search, terminals, the agent adapters
and user panes. `bun scripts/build/binary.ts` builds linux-x64, linux-arm64, darwin-x64,
darwin-arm64 and windows-x64 from any one of them.

## What was built

| Step | What                                                                                                                                     | Where                                                                                                                                                                                                                                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | A child is the program run again, `<self> child <id> <pane-id> <dir>`, the same from source and compiled; `process.child` names it by id | `self-command.ts (./packages/kernel/loader/src/self-command.ts:1)`, `program.ts (./packages/apps/cli/bin/program.ts:1)`, `child.ts (./packages/apps/cli/bin/child.ts:1)`, `children.generated.ts (./packages/apps/cli/bin/children.generated.ts:1)`, `pane-process.ts (./packages/apps/server/src/pane-process.ts:1)` |
| 2    | The client is embedded and served by the static handler it already had; ripgrep is embedded and copied once to `~/.cache/pane-ade/bin`   | `static.ts (./packages/apps/server/src/static.ts:1)`, `embedded-client.ts (./packages/apps/server/src/embedded-client.ts:1)`, `binary-plugins.ts (./scripts/build/binary-plugins.ts:1)`, `embedded-ripgrep.ts (./scripts/build/embedded-ripgrep.ts:1)`, `compiled.ts (./packages/apps/cli/bin/compiled.ts:1)`         |
| 3    | A runtime plugin answers a pane's imports of the host packages; the sources of `sdk`, `core`, `protocol`, `ui` are written for editors   | `embedded.ts (./packages/kernel/loader/src/embedded.ts:1)`, `writeHostSources`, `host-modules.ts (./packages/kernel/loader/src/host-modules.ts:1)`                                                                                                                                                                    |
| 4    | `agent-claude` and `agent-codex` are commands of the program; the daemon uses the system's own service manager and no pm2                | `program.ts (./packages/apps/cli/bin/program.ts:1)`, `backend.ts (./packages/panes/acp/src/server/backend.ts:76)`, `codex-adapter.ts (./packages/panes/acp/src/server/codex-adapter.ts:1)`, `daemon.ts (./packages/apps/cli/bin/daemon.ts:51)`                                                                        |

## Decisions

- **One form for a child.** The entry point says once how the program starts itself
  (`setSelfCommand`: `[bun, pane-ade.ts]` from source, `[binary]` compiled), and a child is that
  command plus `child <id> <pane-id> <dir>`. `Bun.main` is read in one place, the source entry,
  so a test run (where it names the test file) sets the command in a preload instead
  (`setup-self-command.ts (./scripts/test/setup-self-command.ts:1)`). A user pane's child takes the path of its server entry for `<id>`.
- **A generated registry of children.** `registry.ts (./scripts/gen/registry.ts:1)` writes `children.generated.ts (./packages/apps/cli/bin/children.generated.ts:1)` from every pane package that exports
  `./child`; the kernel's search is added by hand in `children.ts (./packages/apps/cli/bin/children.ts:1)`. Each entry is a lazy `import()`, so a child
  loads only its own pane. It lives in the CLI, not in composition: composition's type check
  includes the DOM library, which the child code does not compile under.
- **No tracked generated asset list.** The list of the client's 358 files and the list of
  host modules are made in memory by the build plugin, from `dist/` and the packages, so nothing
  tracked goes stale and `bun run fix` has no new step. A source run reads the client from disk as before.
- **Flags: `minify` and `bytecode`.** Bytecode halves the start (linux-x64, six runs, 2026-12-14: server listens
  after 0.95 s against 1.85 s, `--version` 85 ms against 320 ms, 149 MB against 135 MB); each of the six children is a start of its
  own. The program does not read `bunfig.toml`, `.env`, `package.json` or `tsconfig.json` of its folder.
  Why `minify` adds nothing to bytecode is a hypothesis the numbers fit, not a proven cause: bytecode is made from parsed code, so it
  already skips the parse a smaller source would speed up. Median of six on linux-x64, no flag at fault:

  | minify | bytecode | size   | `--version` | listens |
  | ------ | -------- | ------ | ----------- | ------- |
  | no     | no       | 135 MB | 401 ms      | 2.06 s  |
  | yes    | no       | 132 MB | 341 ms      | 2.05 s  |
  | no     | yes      | 153 MB | 111 ms      | 1.14 s  |
  | yes    | yes      | 149 MB | 110 ms      | 1.21 s  |

  The 1.14 against 1.21 s is noise (runs vary by more than that), so `minify` is kept for its 4 MB.
- **ripgrep.** The target's package `@vscode/ripgrep-<os>-<arch>` is used from `node_modules` when this
  machine has it and is otherwise downloaded from npm and checked against the hash `bun.lock` pins (the tarball is cached in
  `dist/cache` and unpacked afresh each build). The binary embeds the SHA-256 of its ripgrep, copies it to `~/.cache/pane-ade/bin`
  through a private folder and an atomic rename, and reuses a file there only when its hash matches. The file is named `rg-<12 of its SHA-256>` so two programs with different versions never replace each other's (`unpack-ripgrep.ts (./scripts/build/unpack-ripgrep.ts:1)`, shared with the SSH helper). The SSH helper embeds the ripgrep of its target the same way (`host.ts` passes `ripgrepPlugin` the target's package) and unpacks it before its hello: search on an SSH host runs it, so the host needs no `rg` and an `rg` on its PATH is used only when the unpack failed. `host.ts` moved from the `bun build --compile` command to `Bun.build({ compile })` (plugins cannot be given to the command), with the config files of the folder the program runs in left unread (`autoloadBunfig`, `autoloadDotenv`, `autoloadTsconfig`, `autoloadPackageJson` all off), as the binary is built. That a built helper starts and says hello is checked by `helper-targets.ts (./scripts/test/helper-targets.ts:1)` (the helper of this machine says hello with the build id and unpacks its ripgrep under a scratch home and runs it; the other targets are checked for their file header) and, for windows-x64, by `ssh-windows-smoke.ts (./scripts/test/ssh-windows-smoke.ts:1)` against a real host. The helper start on a Windows 11 host (ssh launch to hello, median of 8, warm): 2.1 s without the ripgrep, 2.0 to 2.2 s with it; the first run after the `bin` folder was deleted (unpack included) took 1.8 s, so the unpack and the SHA-256 of the 5 MB file are below the noise of a login (about 0.3 s), and the hash is kept. A helper is about 5 MB larger for it (windows-x64 126 MB, linux-x64 120 MB, darwin-x64 108 MB); its build id counts the pinned ripgrep version.
- **Agent adapters.** `agent-claude` is `runClaudeAdapter`, which the SSH helper already carried;
  `agent-codex` runs the `codex-acp` package, which starts the `codex` that `CODEX_PATH` names. A compiled binary's local chats run
  `<self> agent-claude|agent-codex` and name the `claude` or `codex` on the `PATH` in `CLAUDE_CODE_EXECUTABLE` or `CODEX_PATH`, the way another
  host already does; a source run keeps the adapter package and the agent program it pins. Only the `acp` child gets `PANE_ADE_SELF`
  (`process.runsProgram` in its manifest), so no terminal inherits it.
- **Codex download.** The vendored `@openai/codex` is 424 MB, so the binary cannot carry it. When no `codex` is on the
  `PATH`, the first Codex chat downloads two files of the GitHub release `rust-v<version>` (version = the one `codex-acp`
  runs; a test holds `CODEX_VERSION` equal to the installed `@openai/codex`): `codex-<target>.tar.gz` and
  `codex-code-mode-host-<target>.tar.gz`, the sidecar `codex` looks for next to itself (without it Codex warns that code mode
  is unavailable). Each streams to disk under a size cap (256 MB) and a 10 minute timeout and is checked against the SHA-256
  pinned in `codex-program.ts`; the unpacked executables are checked against pinned digests too, and again before use, so a
  missing or changed file is downloaded afresh. They live in `~/.local/state/pane-ade/codex/<version>/`, a 0700 folder, and
  `CODEX_PATH` names `codex`. Only linux-x64 has a row (the one that was downloaded and run); any other platform fails the chat
  with "codex download is not supported on <platform>: put codex on the PATH". Claude is not downloaded: its login lives in the user's own install, and
  the user's `codex` on the `PATH` always wins. Chosen over asking the user to install (a first chat that fails) and over
  embedding (+120 MB per binary). The download is a runtime step of a chat, not of the build, so the binary stays at 149 MB.
  **The SSH helper never ships or downloads an agent program** (`host-entry.test.ts` fails if `codex-program.ts` is in its bundle).
- **Daemon without pm2.** `renderUnit` (systemd user unit), `renderPlist` (launchd job) and `renderTask` (Windows
  scheduled task, logon trigger, restart after a failure) are pure and unit-tested; `systemd-analyze verify` accepts
  the rendered unit. Run for real on 2026-12-14: `enable`, `status`, `restart`, `disable` and a kill that systemd undoes on this WSL
  (systemd user unit), and `enable`, `restart`, `disable` of the Windows task on a local Windows 11 (see the Windows task below). pm2 and its 100 packages are gone from the dependencies.

## Caveats

- **Size.** 149 MB (linux-x64) to 155 MB (windows-x64): the Bun runtime is most of it.
- **Claude Code is the user's own; Codex is downloaded when missing.** The adapters are in the binary, the agents are not.
  A Claude chat needs `claude` on the `PATH` (the SDK's own copy is a platform package a binary cannot find). A Codex
  chat uses `codex` on the `PATH` too, and with none downloads the release the `codex-acp` dependency pins (below).
- **A pane's own dependencies** (zod, say) still need `bun install` in its folder. `kysely` and `@pane-ade/contracts/<id>` types are not written to the config folder, so an editor shows them as unresolved.
- **The Windows task** needs the `UserId` of the user in its trigger and principal: without it `schtasks /Create` answers "Access is denied" to a user who is not an administrator. A task run as the logged-on user opens a console window (a `S4U` task, which has none, is refused to that user), so the action is `conhost.exe --headless cmd.exe /d /s /c "<program> ... >> <log> 2>&1"`: no window, and the output in `daemon.log`. `schtasks /End` ends only the `conhost` and leaves the `cmd` and the program running, so `stop` and `restart` also end the `cmd` named by the log path, with `taskkill /T`. Not checked: that the logon trigger fires (needs a log off), and a program path with `%` or `"` is refused.
- **Helper builds for other targets.** `bun scripts/build/host.ts linux-x64 windows-x64 darwin-x64` cross-compiles each from one machine
  (112, 119 and 101 MB; one build id for all). Run on 2026-12-14: linux-x64 here (hello, file read, command, terminal, `agent-claude`
  initialize) and windows-x64 on Windows 11 (hello with the `C:/` home). The darwin-x64 file is a Mach-O and was not run. A Windows host is
  served (`native-windows.md (./docs/plans/native-windows.md:1)`, "A Windows machine as an SSH host"), so windows-x64 is in the default list. `scripts/test/helper-targets.ts (./scripts/test/helper-targets.ts:1)`
  repeats it: it builds the three, checks each header and runs the one for this machine. The helper never carries or downloads `claude` or
  `codex`: a host's chats run its own, and `host-contents.test.ts (./scripts/build/host-contents.test.ts:1)` fails if the bundle takes in a package for either, or any native file other than the one ripgrep of its platform.
- **Helper download.** A server with no `dist/host` (a compiled one) fetches `helper-id` and `HELPER-SHA256SUMS` from the GitHub release of its own version, then a platform's helper when a host needs one, into `~/.local/state/pane-ade/host/<version>/` (0700), with a size cap, a timeout and a digest check before every use; offline it keeps the last run's id. `release.yml (./.github/workflows/release.yml:1)` builds the five helpers and attaches them with the sums. Not run against a real release yet.
- **Not run:** macOS (the launchd job is only rendered and unit-tested) and ARM builds, an upgrade over an older binary's
  extracted ripgrep when the sizes match.

## Verification (2026-12-14)

Linux x64: `bun run verify`; `binary-smoke.ts (./scripts/test/binary-smoke.ts:1)` against the binary with the repo hidden
(`unshare -rm`, an empty folder bound over the checkout): the client (`/`, a deep route, a hashed asset immutable and gzip,
a missing asset 404), the six children, a terminal, search with a wire path, the `todo` and `tasks` user panes with the SDK types written, and
`agent-claude` answering `initialize`. Windows x64: the cross-compiled `.exe` on Windows 11 runs the same script
(PowerShell, `cmd.exe` and Git Bash terminals included) and passed, with the checkout's Windows junction case and the task quoting tests run there too.

Real chats, linux-x64 binary as a server (`ctl` `pane.create`, `acp.open`, `acp.prompt`, with a throwaway `HOME`): a Claude
chat (the `claude` on the `PATH`) and a Codex chat with no `codex` on the `PATH`, which downloaded `codex` and its
`codex-code-mode-host` into `~/.local/state/pane-ade/codex/0.171.0/`; each answered `pong` and ended its turn. Not run: the
Codex download on macOS, Windows and ARM (no row), and a Claude or Codex chat in a
Windows or macOS binary.

## Left

- A CI release workflow: build each target, smoke it on its own runner, attach the files to a release.
- Signing: macOS notarization and a Windows certificate; both flag an unsigned download.
- macOS and ARM runs; the launchd install on a real Mac, and the Windows logon trigger firing at a real logon.
- Write types for `kysely` and the contracts.
- Update in place: the binary replaces itself, or a package manager does.
