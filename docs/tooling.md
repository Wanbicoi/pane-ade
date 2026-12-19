# Tooling

Read when you set up a worktree, run the app, or run `verify` or `fix`.

## Worktree setup

Worktrees do not share `node_modules`. The `post-checkout`, `post-merge` and `post-rewrite` hooks run `bun install` on `git worktree add`, `checkout`, `merge` and at the end of a `rebase` (a rebase checks out only its starting commit). `git reset` runs no hook, so after a reset, or when a hook warned, run `bun install` by hand. `docs/gen/` (behavior tree, css hooks, config) is gitignored: `bun install` generates it and `bun run fix` regenerates it.

## Dev server

- `bun run dev` runs a throwaway DB with the example config and prints the per-checkout API and UI URLs. The main checkout keeps ports 4780 and 5173.
- `bun scripts/dev/local.ts` runs with your real config and DB.
- Run each worktree's stack as its own process.

## Background service

- `pane-ade daemon enable` runs the server in the background and starts it now and at login, as the system's own service, with no root and no process manager: a systemd user unit (`~/.config/systemd/user/pane-ade.service`, `Restart=on-failure`) on Linux, a launchd job (`~/Library/LaunchAgents/dev.pane-ade.plist`, restarted after a failure, output in `~/.local/state/pane-ade/daemon.log`) on macOS, a scheduled task named `pane-ade` (at logon, for the user who enabled it, no console window, output in the same log file, restarted after a failure) on Windows. It runs the program that enabled it (`selfCommand`, `self-command.ts (./packages/kernel/loader/src/self-command.ts:1)`), so a compiled binary keeps running itself.
- `pane-ade daemon status|restart|logs|disable` manage it. `logs` follows the journal on Linux and the log file (`~/.local/state/pane-ade/daemon.log`) on macOS and Windows.
- Start before login on Linux needs `sudo loginctl enable-linger $USER` once. `daemon.ts (./packages/apps/cli/bin/daemon.ts:1)` renders each definition (unit-tested); the Linux and Windows installs were run by hand (2026-12-14), the macOS one never ran, and none runs in CI.

## Single binary

`bun scripts/build/binary.ts [--current] [<platform>...]` builds pane-ade as one executable per platform into `dist/bin/pane-ade-<os>-<arch>` (`.exe` on Windows): linux-x64, linux-arm64, darwin-x64, darwin-arm64, windows-x64. It builds the client first (`--reuse-client` keeps `packages/apps/client/dist`), then compiles `compiled.ts (./packages/apps/cli/bin/compiled.ts:1)` with the plugin in `binary-plugins.ts (./scripts/build/binary-plugins.ts:1)`, which embeds the client files, the host modules, the sources of the host packages and the target's ripgrep (fetched from npm and checked against the registry's hash when this machine has no copy). Nothing the build makes is tracked. The binary needs no repo, no Bun and no `node_modules`; `single-binary.md (./docs/plans/single-binary.md:1)` has the size, the startup time and what it cannot do yet.

`bun scripts/test/binary-smoke.ts` drives one: `PANE_ADE_BIN=<binary> PANE_ADE_EXAMPLES=docs/examples/user-panes`. Build the script as a program too (`bun build --compile scripts/test/binary-smoke.ts`) to run it where Bun is not installed, or with the repo hidden (`PANE_ADE_REPO_HIDDEN`).

## Native Windows (server from source)

- Run `bun packages/apps/cli/bin/pane-ade.ts` with Bun on Windows, with or without `SHELL`. Terminals use PowerShell when it is on the `PATH`, else `ComSpec`. `pane-ade daemon` registers a scheduled task; the compiled binary builds with `bun scripts/build/binary.ts windows-x64`.
- `windows.yml (./.github/workflows/windows.yml:1)` runs `bun test --isolate` on `windows-latest`, and `windows-smoke.ts (./scripts/test/windows-smoke.ts:1)` (boot, a terminal in each shell with output, resize and non-ASCII text, a ripgrep search). A test that needs `sh`, a POSIX permission or a file symlink skips itself on `win32`; the rest of `bun run verify` is Linux-only. `native-windows.md (./docs/plans/native-windows.md:1)` lists what still skips and why.

## Verify

Run `bun run verify` before committing; the hooks run it too. A Markdown-only commit runs `verify --only docs`. There is no pre-push hook: CI runs the full gate on every push to `main` (`ci.yml`, `windows.yml`), and the release waits for both to pass (`release.yml`'s `gate` job). `scripts/verify/verify.ts` lists the steps, and `--only <step>` runs one. Run tests with `bun run test` (`bun test --isolate`): a plain `bun test` shares one process, and a `mock.module` stub then leaks into later files.

- Runs queue machine-wide, one at a time, and a tree that already passed exits at once. A tree that differs from a passed one only in Markdown skips the tests, unless a test file names one of those docs by path. Exit code 75 means the queue stayed busy: retry, and run verify in the background when others are ahead. `VERIFY_NO_CACHE=1` ignores the pass cache.
- Let the pre-commit hook run for code changes; use `--no-verify` only for docs-only commits.
- Commits land on a worktree branch: the pre-commit hook refuses one on `main`, which takes work by fast-forward.
- The `react-rules` step enforces one exported component per file and a named `Props` interface; see `rules/README.md`.
- The `boolean-params` step enforces GN-23 (no boolean flag parameters); its baseline is boolean-params.baseline.json (./scripts/check/boolean-params.baseline.json).
- After editing `@unit`/`@call` comments, run `bun run verify --only docs`, then `bun run fix` to regenerate the behavior tree.

## Fix

`bun run fix` is the one generate command: every generator (themes, icons, css hooks, config docs, behavior tree, registry, pane API snapshot, db schema), then the formatter.

## Gate gotchas

knip ignores tests, so an export used only from tests, or a file loaded by path (a child `entry`), needs `/** @public */` or a `knip.json` entry.

## Benchmarks and smoke runs

- `bun run bench:terminal` is the terminal's performance gate.
- `bun run smoke:server` boots a real server and drives it without a browser.
