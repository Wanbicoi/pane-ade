# Native Windows server

Status: phases 1 to 6 done (2026-12-12 to 2026-12-13); the whole test suite and the smoke run pass on a local Windows 11, and the workflow has not run on GitHub yet. Records a spike and the order
of work. Today only Linux and macOS are supported; on Windows the server
runs through WSL (see `TODO.md (./docs/TODO.md:28)`, "Support a native Windows server").

## Goal

A developer on Windows runs pane-ade as a native process: the server, the terminal,
files and search, with the browser on the same machine. Distribution (a compiled
binary, a tray, autostart) comes after the server works and is not part of this plan.

## Spike (2026-12-12)

Run from source with a portable Bun 1.4.4 (the version the repo pins) on Windows 11
(build 26300): `git clone`, `bun install --ignore-scripts`, then
`bun packages/apps/cli/bin/pane-ade.ts --safe --port 4791`. Nothing was compiled.

| Check                                              | Result                                                                                                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `Bun.spawn({ terminal })` (PTY)                    | Works through ConPTY: output, exit code, `resize`.                                                       |
| `bun:sqlite`, `fs.watch` (recursive), `spawnSync`  | Work.                                                                                                    |
| Server boot                                        | Listens and answers HTTP 200, with a database in `%TEMP%`.                                               |
| `terminal.start` through the server, `SHELL` unset | Fails: `ENOENT uv_spawn '/bin/sh'`.                                                                      |
| The same with `SHELL=cmd.exe`                      | Starts (`running: true`, a pid, the Windows cwd); `terminal.input` is accepted; `terminal.kill` ends it. |

Checked later (2026-12-13, `windows-smoke.ts (./scripts/test/windows-smoke.ts:1)`): typed output in PowerShell, `cmd.exe` and Git Bash, resize through the server,
non-ASCII output, killing a shell's children, and ripgrep on a Windows folder. Checked later (2026-12-14): the browser terminal view from a Chromium on WSL, not a Windows browser (below), and the compiled build. A Windows host reached over SSH is in "A Windows machine as an SSH host".

## What fails today

| #   | Where                                                                                                                                                         | Failure                                                                                              | Direction                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1   | `FALLBACK_SHELL` (`local-host.ts (./packages/kernel/core/src/local-host.ts:39)`)                                                                              | `/bin/sh` is the default when `$SHELL` is unset, which is always the case on Windows.                | Pick the default in that one place: `ComSpec`, or PowerShell when found. |
| 2   | `linkHostPackages` (`links.ts (./packages/kernel/loader/src/links.ts:31)`)                                                                                    | `symlinkSync(..., "dir")` fails with EPERM without the symlink privilege, so user panes do not load. | Use a junction on `win32` (needs no privilege).                          |
| 3   | `themes.ts (./scripts/gen/themes.ts:165)`                                                                                                                     | The same symlink, so `bun run fix` aborts.                                                           | Same junction, or skip the link.                                         |
| 4   | Contract check in `registry.ts (./scripts/gen/registry.ts:219)`                                                                                               | Reported "contract acp changed without a version bump" on a clean Windows clone.                     | Find the cause (line endings or path separators in the hash).            |
| 5   | Paths: `normalizeAbsolutePath` (`file-target.ts (./packages/kernel/ui/src/file-target.ts:88)`), `expandHome`, `isPathInside`, 131 files importing `node:path` | Everything assumes `/`-rooted paths.                                                                 | One wire form for a path, converted at the host boundary (phase 3).      |
| 6   | Login environment (`login-environment.ts (./packages/kernel/host/src/login-environment.ts:63)`)                                                               | Runs `$SHELL -l -c`.                                                                                 | Windows has no login shell: use the process environment.                 |
| 7   | Process stop (`SIGHUP`, `SIGTERM`, `process.kill`)                                                                                                            | Windows has no `SIGHUP`, and killing a shell may leave its children.                                 | Kill the tree (`taskkill /T` or a job object); test it.                  |
| 8   | CI                                                                                                                                                            | There is no workflow, and nothing runs on `win32`.                                                   | Phase 2.                                                                 |

`@vscode/ripgrep` ships a Windows binary and search works; `--path-separator /` is honored for `--files` but not for the paths of `--json` matches (checked on Windows), which `relativeOutput (./packages/kernel/search/src/server/ripgrep.ts:185)` turns into wire paths for a local host. The SSH helper
(`uname`, `sh`, `chmod`) matters only for a Windows machine as a target host, which "A Windows machine as an SSH host" below covers.

## Phases

Each phase is one scope and lands green on Linux first.

1. **Reproduce on Windows in CI.** A `windows-latest` job that runs `bun install`, the
   typecheck, the server boot and the terminal start above. It is red until the fixes land.
   Done when the failures in the table show up as red steps.
2. **Symlinks and shell.** Rows 1 to 3: a junction on `win32`, and a Windows default
   shell chosen in `local-host.ts (./packages/kernel/core/src/local-host.ts:47)`. Each gets a test that is red before the change.
3. **One path model.** Pick the form a path has on the wire (for example `C:/Users/me`),
   make `normalizeAbsolutePath`, `expandHome` and `isPathInside` drive-aware, and convert
   at the host boundary. Cover `C:\` links in pane text (`TODO.md (./docs/TODO.md:29)`). This is the largest
   phase and the one most likely to disturb Linux, so it comes with tests first.
4. **Processes.** Rows 6 and 7: the environment without a login shell, and a tree kill.
   Verify with PowerShell, `cmd.exe` and Git Bash, and with resize and non-ASCII output.
5. **The registry check.** Row 4, once its cause is known.
6. **Docs.** Remove the "not supported" lines in `tooling.md (./docs/tooling.md:24)` and `TODO.md (./docs/TODO.md:29)`, and
   describe the Windows shell and path choices in `services.md (./docs/architecture/services.md:79)`.

## Status (2026-12-12)

| Phase | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `windows.yml (./.github/workflows/windows.yml:1)` plus `windows-smoke.ts (./scripts/test/windows-smoke.ts:1)`. Not run on GitHub yet; the same steps pass on a local Windows 11 with Bun 1.4.4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2     | Done: `fallbackShell`, `directoryLinkType` (junction), the same junction in `themes.ts (./scripts/gen/themes.ts:165)`. `linkHostPackages` now compares real paths, as a junction reads back with another form.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 3     | Done. A path crosses the wire as forward slashes with the drive kept (`C:/Users/me`). `wire-path.ts (./packages/kernel/core/src/wire-path.ts:1)` is the one reading of it (`resolveWirePath`, `isAbsoluteWirePath`, `relativeInside`), shared by the browser and the server, because `node:path` cannot serve the browser and returns `\` paths on Windows. `\` separates only after a drive or a UNC prefix (`C:\`, `\\srv`, `\\?\`), so a Linux file name with a backslash stays; a drive or UNC path compares without case (`C:/Foo` is inside `c:/foo`), any other path keeps it. Not covered: a `file://` URL with a host, 8.3 short names (`TROYHO~1`) against long ones, and the reserved names. |
| 4     | Done: no login shell on `win32`; `treeKillCommand` and a `taskkill /T /F` kill, tested with a real grandchild. PowerShell, `cmd.exe` and Git Bash run in the smoke run with output, resize and non-ASCII text.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 5     | Done. Cause: the contract hash included `\packages\...` paths on Windows (`registry.ts (./scripts/gen/registry.ts:219)`); separators are now `/`. Line endings are held by `.gitattributes`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 6     | Done.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Tests (2026-12-13, Bun 1.4.4 on Windows 11, `bun test --isolate`): 592 failed before this work, then 10 files; now about 3590 tests in 381 files, 110 skip, and two full runs failed 0 and 3 tests. The 3 were flakes that pass on a rerun: two 8 s ready timeouts (the file-tree example, a cold start, see below) and an EPERM on a `rename` in `market.test.ts (./packages/kernel/loader/src/market.test.ts:468)`, a folder another process held for a moment (Defender or the search indexer).
The causes, in the order they were found:

| Cause                                                                                      | Fix                                                                                                                                         |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `mkdir(".")` recursive throws EEXIST for the `:memory:` database                           | `openPaneDatabase` skips it (the most failures: about 300 layout, workspace and server tests).                                              |
| An open SQLite file locks `rm` (EBUSY): kysely-bun-sqlite never finalizes its statements   | `CachingDatabase` in `index.ts (./packages/kernel/db/src/index.ts:21)` runs each query through the cached `query`, which `close` finalizes. |
| A stopped child holds its files a moment after its exit                                    | `removeScratch (./packages/apps/server/src/test-dir.ts:1)` retries the removal for 5 s; the smoke run uses it too.                          |
| EPIPE for a write to a child that just exited                                              | `spawnChild` closes the peer instead of failing the caller (`child.ts (./packages/kernel/loader/src/supervisor/child.ts:54)`).              |
| `sh`, `sleep`, `cat`, `env`, `stty`, `#!/bin/sh` fakes, `chmod 000`, file symlinks (EPERM) | Simple ones run `process.execPath`; the rest skip on `win32` (`test.skipIf`), which keeps their Linux coverage.                             |
| Hand-built paths (`node:path` `join` and `resolve`, `startsWith("/")`, `${root}/${name}`)  | `resolveWirePath`, `isAbsoluteWirePath` and `relativeInside` from `wire-path.ts (./packages/kernel/core/src/wire-path.ts:1)`, or `pathe`.   |
| `fs.watch` names a file with `\`, and the test fired `a/b`                                 | `fire` in `watch.test.ts (./packages/kernel/loader/src/watch.test.ts:51)` names it as the OS does.                                          |
| ripgrep prints `sub\a.txt` on Windows                                                      | `relativeOutput (./packages/kernel/search/src/server/ripgrep.ts:185)` for a local host; found by the smoke run.                             |

Not Windows problems: the editor pane has no failure (the 295 once counted came from the end summary, which prints each failure
again under the last file header), and the happy-dom "Failed to load iframe page" lines are logged by passing tests.
The jira example needs its own `bun install` (the workflow runs it).

Skips: 74 sites in 25 files (76 in 26 before), each one `sh` or another POSIX tool (`cat`, `sleep`, `stty`), a POSIX permission, a file symlink (EPERM), or a file name with a backslash.
Two were removed: `child-services.test.ts (./packages/apps/composition/src/server/child-services.test.ts:58)` ran its panes in the test process, whose database stays open, and Windows cannot
delete an open file; it now leaves the folder to the temp cleaner on `win32`. The todo example (`todo-example.test.ts (./packages/kernel/loader/src/todo-example.test.ts:77)`) ran all 18 tests:
it does report ready (about 1 s warm). Its failures were a hang of `expect(call).rejects` (see the startup section) and are avoided by `rejection`. Added: the tasks example's list tests need `sh` (`list.test.ts (./docs/examples/user-panes/tasks/src/server/list.test.ts:1)`), and
`doctor-facts.test.ts (./packages/apps/server/src/doctor-facts.test.ts:57)` expects ENOTDIR, which Windows reports as ENOENT.
Every remaining skip fails when run on Windows (checked with all skips off: 121 of 340 tests fail, each for one of those reasons); `cat`, `sleep` and `sh` stand-ins could run through `process.execPath`, about 40 tests in the terminal, host and acp backend suites.

Backslashes: `createLocalHost` converts the OS's `realpath` and `homedir` to forward slashes on `win32` only, so a backslash in a Linux file name stays in it.
`wire-path.ts (./packages/kernel/core/src/wire-path.ts:1)` reads `\` as a separator only after a drive letter or `\\`, hiding the others from `pathe` (which turns every `\` into `/` on every platform) behind a private character; tests pin both sides. `folderName` and the `split("/")` display names still take wire paths.

## Slow start of a pane process (2026-12-13)

`git-replacement.test.ts (./packages/apps/server/src/git-replacement.test.ts:1)` once missed its 8 s ready window, and a todo example run looked as if the pane never reported ready. Measured with the child
(`entry.ts (./packages/kernel/loader/src/host/entry.ts:1)`, a scaffolded pane, a junction to the host packages), the time from spawn to `pane.ready`:

| Case                                              | Linux (WSL2) | Windows 11    |
| ------------------------------------------------- | ------------ | ------------- |
| `bun -e 0`                                        | 15 to 20 ms  | 50 to 140 ms  |
| import `@pane-ade/sdk/server`                     | 90 to 100 ms | 300 to 440 ms |
| the same import from the repo, not through a link | not measured | 250 to 330 ms |
| child to `pane.ready`, warm                       | about 200 ms | 870 to 970 ms |
| the same, with an empty transpile cache           | not measured | 2.0 s         |
| the first start after the files were synced       | not measured | 16.6 s, once  |

There is no error and no repo cause: a start costs about 4.5 times as much on Windows because each module is a file open (Windows Defender real-time protection is on
here), the junction costs nothing, and the transpile cache costs one second. The 16.6 s and one 8.4 s `beforeAll` timeout came on the first run after many files had been written; rewriting 345 files by hand did not reproduce it,
so the cause is a cold cache of the machine (scanning of new files), not something the repo does. The default window stays 8 s; a start that is cold can miss it and the pane then restarts. A run on a fresh clone
is the one to expect it on.

A cold start of the compiled program (2026-12-14, a fresh copy of the 155 MB `pane-ade.exe`, Defender real-time protection on, not elevated) reproduced it: the server listened after 14 to 19 s
where a copy that had run before listens after 1.4 to 2 s, and `search` missed its 8 s window in 4 of 6 fresh copies (the pane restarted and came up). During the wait the program held 0.4 s of CPU, no
network connection and every thread in a wait, so the time is the system's first use of a new unsigned executable (the first `--version` alone took 3.4 s, then 160 ms), not the repo's code. Extracting ripgrep
into the cache folder is not the cause (a warm program with the cache folder deleted started in 1.4 s in two of three runs). It did not reproduce every time (one fresh copy listened after 5 s), which fits a
scanner. The window stays 8 s and nothing in the repo is changed for it; a signed release (single-binary.md, signing) is the fix on the user's side. Not proven: why `search` is the pane that misses it.

The todo example's "never ready" was another thing: with its skip removed, `refuses to move before an unknown todo` waits for ever. The child writes its error reply (logged on both sides), and the parent
never reads it, but only for `await expect(server.call(...)).rejects.toThrow(...)` under `bun test`, and not for the same call in `try`/`await`, in a script, or after a `setTimeout(0)`. The rest of the
file then fails on a pane that was killed. That points at Bun 1.4.4 on Windows (a pipe chunk not delivered to a reader), not at the pane; `rejection` in the test avoids it. Not reported upstream.

## Terminal checks (2026-12-13)

`windows-smoke.ts (./scripts/test/windows-smoke.ts:1)` starts the server once per shell (`SHELL` unset, which is PowerShell 7 here; `ComSpec`; `C:\Program Files\Git\bin\bash.exe` when present), starts a terminal
through `ctl`, types through `terminal.input`, and reads the output from the websocket the browser uses (`terminal.output` frames). Each shell prints a command's output, shows 100 columns after `terminal.resize`
(`[Console]::WindowWidth`, `mode con`, `stty size`) and returns `héllo 日本` unchanged. Then a workspace on a temp folder is searched with `search.text`, and the match has a wire path (`C:/Users/...`) and the
relative path `sub/a.txt`. ConPTY moves the cursor where a Unix terminal prints a newline, so the check turns cursor moves into newlines before it reads lines. The browser terminal view was checked on 2026-12-14: the compiled `windows-x64` program on Windows 11, driven from a Chromium on WSL through `localhost` (a pane made through `ctl`, PowerShell 7 in the pane, typing, colours, `é`, `dir` output, resize reflowing the text). The glyph spacing seen there is the Linux browser missing a monospace font, not the terminal. Not checked in a Windows browser, and not: a shell's job control and the Windows console codepage for programs that print ANSI text (`chcp`).

## A Windows machine as an SSH host (2026-12-14)

Run against a Windows 11 on this machine: OpenSSH Server (port 2223; the personal WSL distro keeps 2222 and the work distro 22), a non-admin user, key login, Windows PowerShell 5.1 as the login shell, no `claude`, `codex` or `rg` installed (search runs the helper's own ripgrep). A server on WSL
with `hosts.win = { destination: "paneade@127.0.0.1", port: 2223 }` and the windows-x64 helper (`bun scripts/build/host.ts windows-x64`) passed `ssh-windows-smoke.ts (./scripts/test/ssh-windows-smoke.ts:1)`:
the helper is copied on first use and says hello with the build id and the `C:/Users/paneade` home, a workspace lists its folder, a file with a space and non-ASCII text is written and read over HTTP, a PowerShell terminal
prints output, starts in the workspace folder, takes a resize and returns non-ASCII text, `git` runs on the host (also through the explorer and `git.listChanges`), `where.exe` and `cmd.exe` run with arguments, and
`<helper> agent-claude` answers ACP `initialize` with `CLAUDE_CODE_EXECUTABLE` set from `where.exe claude` (a stub `claude.exe` in `WindowsApps`, removed after). Ending the server ends the helper there.

What broke, and the cause:

| Defect                                                                                                                                         | Cause and fix                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every command was `sh -c '...'`; PowerShell has no `sh`                                                                                        | `ssh-windows.ts (./packages/kernel/host/src/ssh-windows.ts:1)`: the first login is a Windows probe, then the POSIX one. A host's platform is found by what answers, not configured.                                                                                                                                                                                                                        |
| A command that is not found takes PowerShell about 14 s (command discovery), so a POSIX probe first cost 14 s                                  | The Windows probe goes first: a POSIX shell fails `powershell` at once, so a POSIX host pays one quick failed login.                                                                                                                                                                                                                                                                                       |
| Quoting differs between PowerShell and `cmd`, and a path may hold spaces and `'`                                                               | A script is never put on the command line: `powershell -NoProfile -NonInteractive -OutputFormat Text -EncodedCommand <base64 of UTF-16>`, which both shells start the same way; a path inside is one single-quoted literal.                                                                                                                                                                                |
| The login's PowerShell runs in ConstrainedLanguage (`[IO.File]`, `[Console]` methods are refused), and a native command's output is not reread | The helper is sent with `sftp` (binary safe; `cat` to a file cannot be done from PowerShell without .NET), then checked (size and SHA-256 against the local helper, each upload in its own `.part`), renamed with `Move-Item`, and removed on any failure. The scripts use cmdlets and `[Convert]`-class operations only. The helper's output reaches `ssh` unchanged (checked with 3 MB of random bytes). |
| `helperPath` always ran through `sh`                                                                                                           | A path with a drive or a UNC prefix (or `~\`) runs through PowerShell (`isWindowsPath`, shared with `backend.ts`); `~/x` follows the host's kind.                                                                                                                                                                                                                                                          |
| A Claude chat looked for `claude` with `sh -c "command -v"`                                                                                    | `hostProgram` (`backend.ts (./packages/panes/acp/src/server/backend.ts:105)`) asks `where.exe` on a host whose home has a drive, and takes the `.exe` match (an npm install leaves a `.cmd` the adapter cannot spawn).                                                                                                                                                                                     |
| `artifactFor("windows-x64")` named a file without `.exe`                                                                                       | `readHelperBuild` adds the extension for a Windows platform; `windows-x64` is in the default `build:host` list.                                                                                                                                                                                                                                                                                            |

A defect the real host showed after review: an install script joined with `;` before `elseif` failed on the host (PowerShell reads `elseif` as a command), and a failure arrives as CLIXML (`powershellReason` reads its message). The exit code of a launched helper reaches `ssh` as 0 or 1 whatever it was, because the login's own PowerShell reports only success or failure.

Search on the host ran after the helper began to carry its own ripgrep (the host has no `rg`): a text search and a file search found a file in `sub ü/nön ascii.txt` under `pane-ade ssh smoke é` and answered `C:/Users/paneade/.../nön ascii.txt` and `sub ü/nön ascii.txt` (ripgrep prints `\` in `--json` hit paths; `relativeOutput` now converts for any host whose home has a drive, not only this machine on Windows). The unpacked file is `C:\Users\paneade\.cache\pane-ade\bin\rg-<12 hex>.exe`. Helper start on this host with and without the ripgrep: no difference beyond noise (see `single-binary.md`). `helper.test.ts` stays skipped on Windows: it starts the helper through `env` and a POSIX login shell, and the test suite cannot run on this host (no Bun for this user).

Not run here: a real `claude` chat (the stub does not speak Claude's protocol, so a session
stays `starting`), a Windows host whose login shell is `cmd` (the scripts avoid PowerShell syntax outside `-EncodedCommand`, but it was not run), windows-arm64, and a host that reaches its disk through a UNC path.

## Decisions (2026-12-13)

- A Linux file or folder name with a literal backslash is not supported where a path goes through `pathe`, which reads `\` as a separator on every platform: the ripgrep hit path, workspace add and `listDirsOn`, acp `files.ts` and `command-kind.ts`, `daemon.ts` and the link label in `session.ts`. No per-site guard. `wire-path.ts` still keeps such a name for the browser helpers, by hiding it from `pathe` behind U+E000; it reads `\` as a separator only after a drive or UNC prefix (`WINDOWS_PATH`), and a Linux path that starts with `//` or `X:` is read as UNC or a drive.
- A `..` past the top of an explorer folder link stays at `/` (it used to fail).

## Out of scope, to plan next

- A compiled `bun build --compile --target=bun-windows-x64` binary. It changes what the
  source run does not exercise: `import.meta.dir` paths, static client files, the ripgrep
  binary and native modules.
- Tray, autostart and distribution (install script, package managers).
- Left from the work above: 8.3 short names (`TROYHO~1`) against long ones, `sh`, `cat` and `sleep` stand-ins that would run about 40 skipped tests through `process.execPath`, and a report of the `expect().rejects` hang to Bun.

## Risks

- Phase 3 touched the client, the wire and the server (see Decisions for what that costs a Linux name with a backslash).
- Windows filesystem rules differ: case-insensitive names, reserved names, long paths,
  locked files on rename and delete.
- The spike ran on one Windows 11 machine; older builds without ConPTY are unsupported.
