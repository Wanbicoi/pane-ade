# Services, pane processes and hosts

Part of [Architecture overview](../architecture.md). Read when a pane runs a child process, calls a service, or runs on another host.

## Services and pane processes

A pane that other panes use publishes a **service**. Its contract lives in
`src/shared/contract/` (imports zod and `@pane-ade/sdk` only, version in `wire.ts`) and exports a `ServiceKey` (`GIT`, `TERMINAL`, `AGENTS`,
`ACP`, `FILE_SEARCH`, `EXPLORER_WATCH`) and a wire description: one entry per method
(positional params as a tuple, plus the result) and one per event, with a
`major.minor` version. `bun run fix` re-exports each contract as
`@pane-ade/contracts/<id>` and records its version and source hash in
[`contracts.lock.json`](../../contracts.lock.json); the `registry` gate step fails when a
contract changes without a version bump. To change a contract, bump its version, then run
`bun run fix`.

A server manifest declares what it `provides` and `requires`. `createServices` orders panes so providers come first, and a
pane whose `requires` has no provider is marked failed while the rest keep
running. Hooks (`router`, `routes`, `publishers`, `paneRuntimes`, `onPaneClose`)
receive a `ServiceAccess` limited to what the manifest declared, so an undeclared
use throws.

The kernel is a provider too: `KERNEL` (workspaces, workspace create/remove/
activate, pane start/restart, path resolution) is called the same way. Pane
start/restart results are typed envelopes (`PaneStartResult`,
`PaneRestartResult`): the runtime's own `info` and `replay` stay opaque to the
kernel, and a pane with no runtime is `undefined` in process and `null` on the
wire.

Workspace writes have one owner. `WorkspaceOperations` (`@pane-ade/layout`) is the
only place a scope lock is taken: it runs one operation over sorted scopes,
opens at most one Kysely transaction, and flushes change notifications after
the commit. A surface's lock is its id (a workspace's id, `dock:<side>`, or a float's `f_<random>`).
`LayoutService`, `SurfaceService`, `DockService` and `WorkspaceService` write
`panes`, `surfaces`, `surface_nodes` (a surface's tree, one row per node) and `workspaces` only
through that operation. A
pane gets no transaction handle and must not write those tables; its own
state lives in its own SQLite file or its pane store.

Six built-in services run in their own child process, supervised exactly like a
user pane (restart with backoff, fail-fast calls while down): **git, search
(kernel-owned, always loaded), the explorer watcher, agents, terminal and acp**. A manifest declares
`process: { child: "<id>" }`; the kernel keeps a proxy typed by the contract in its
registry, so a dependent cannot tell the child from an in-process provider.
A child is the program run again as `<self> child <id> <pane-id> <data-dir>`: `bun packages/apps/cli/bin/pane-ade.ts child ...` from source, the compiled binary's own `child` command in production, one form for both
(`self-command.ts (./packages/kernel/loader/src/self-command.ts:1)`; the entry point names `<self>` once at start). The id names a module in `children.generated.ts (./packages/apps/cli/bin/children.generated.ts:1)`
(generated from each pane package's `./child` export) and `children.ts (./packages/apps/cli/bin/children.ts:1)` (the kernel's search); a child imports only its own.
A user pane's child takes the path of its server entry instead of an id. A manifest with `process.runsProgram` also gives its child `PANE_ADE_SELF` (`<self>` as JSON), for the pane that starts the program's other commands.
Routers, publishers and pane runtimes stay in the kernel as thin adapters over
the service key. Agents and terminal own a SQLite file in their data directory;
the kernel pushes each child its validated config section on start and on every
edit. `media`, `editor` and `web` have no server and are unchanged.

The `acp` service is the client side of the Agent Client Protocol: one session per pane
id, each an agent process on the pane's host (the adapter of the pane's `agent`, Claude or Codex, which is one more command of the program itself, `<self> agent-claude` or `agent-codex`, in a compiled binary (a source run starts the adapter package with the agent program it pins), told to start the `claude` or `codex` on the `PATH` through `CLAUDE_CODE_EXECUTABLE` or `CODEX_PATH` (a compiled program with no `codex` on the `PATH` downloads the pinned one, `codex-program.ts`), on this machine's host,
the program a pane's config names, the adapter another host was sent, or the adapter's installed name on another host) that the child speaks ACP to over stdio. Each agent process starts with
`PANE_ADE=1` and `PANE_ADE_PANE_ID` (its own chat pane), as a terminal does. The session advertises
only the question form (`elicitation.form`) to the agent, so the agent runs its own commands and file
access; the client offers no terminal or file capability.

An agent that takes MCP servers over ACP (`mcpCapabilities.acp`, the Claude adapter) also gets
the card tool: an MCP server, `pane-ade-ui` with the one tool `show_ui`, served by the session
over the chat's own connection (`mcp/message`), so no extra process runs on any host
(ui-tool.ts (./packages/panes/acp/src/server/ui-tool.ts:1)). The tool takes an OpenUI Lang
program, checks it against the card catalog (ui-catalog.ts (./packages/panes/acp/src/shared/ui-catalog.ts:1))
and answers with the errors, or that the card is shown. The catalog's parts are pane-ade's own,
drawn from the chat's controls: text, stats, tags, callouts, lists, steps, tables, images and
galleries (files on the agent's host, never URLs), separators, buttons, forms, bar, line, area and
pie charts, and the containers row, tabs and accordion. Its call needs no permission. When the
agent appends to its instructions (`sessionCapabilities.systemPrompt`), the session adds a rule
to end reviews and decisions with one card, using Markdown in its text, list items and callouts,
and to keep its text reply to two short lines that do not repeat the card. The transcript draws the call's input as a `ui`
entry, so a loaded session shows its cards again; a click on a card is the user's next message.
The pane's `cards: false`, or the header's Cards item, starts the session without either.

Rules the channel keeps:

- **Order.** One provider's events reach a subscriber in emit order, across all of
  that provider's event streams. There is no order across providers.
- **Loss.** An event emitted before a subscriber attached is lost. After a
  provider restarts, or a subscriber overflows its buffer, the consumer gets a
  `resync` (`onServiceResync`) and refetches state. A terminal restart ends every
  PTY, so tracked panes receive `terminal.exit` and the agents process drops its
  transient records.
- **Size.** A protocol line is capped at 20 MiB, both ways; a line over the cap is
  dropped and logged, and a larger result must paginate or use the HTTP data plane. A trailing `AbortSignal` on a contract method becomes
  a cancel request.
- **Failure.** A call to a provider that is down fails at once with
  `PROVIDER_UNAVAILABLE`; a call to a service the caller did not declare fails
  with `UNDECLARED_SERVICE`.

A user pane replaces a built-in by filling its slot and serving the same
contract id; `pane-ade check-contract <pane-id>` runs the built-in's conformance
suite against it. See [loader.md](../loader.md).

## Hosts

A `wsl` host (`type: "wsl"`, with `distro` and an optional `user`) is a WSL distro as one user, reached through `wsl.exe` on the Windows machine pane-ade runs on. `connectWsl` (`wsl.ts (./packages/kernel/host/src/wsl.ts:131)`) copies the Linux helper of this build into the user's `~/.cache/pane-ade` when its size differs, then runs it as `wsl.exe -d <distro> [-u <user>] -- sh -c 'exec "$HOME/…"'`; its standard input and output carry the same line protocol as an SSH host. Each user is its own host, with its own home. The built-in panes need no change: they reach files, processes and the agent through the host.

On Windows the local host differs in three places, all in `local-host.ts (./packages/kernel/core/src/local-host.ts:47)` and the host helper: its `shell` is PowerShell or `ComSpec` when `SHELL` is unset (`fallbackShell`); `kill` ends the process tree with `taskkill /T /F` (`treeKillCommand`, `local-host.ts (./packages/kernel/core/src/local-host.ts:204)`), because Windows has no process groups; and a helper's login environment is the process environment, because there is no login shell. A path crosses the wire as forward slashes with the drive kept (`C:/Users/me`); `wire-path.ts (./packages/kernel/core/src/wire-path.ts:1)` reads it for the browser and the server, and the host converts the OS's own paths (`realpath`, `homedir`, ripgrep match paths) on `win32` only (`native-windows.md (./docs/plans/native-windows.md:1)`). A Linux name with a literal backslash is not supported where a path goes through `pathe`, which reads `\` as a separator everywhere; `wire-path.ts` reads `\` as one only after a drive or UNC prefix.

A **host** (`packages/kernel/core/src/host.ts`) is where a workspace's files are and its
processes run: `fs` (list, stat, read, write, mkdir, canonical paths), `exec.run` (a command to
completion) and `exec.spawn` (a process that keeps running, with a PTY or pipes), plus the `home`
of the user it runs as. A pane never names `node:fs` or `spawn` for a workspace's files: it asks
the workspace's host. `WorkspaceLookup.host(workspaceId)` gives an in-process pane its host;
`WorkspaceLookup.root`, `resolve` and `locate` canonicalize paths on it.

A host is also a message exchange (`host-protocol.ts`): a `HostCall` per operation, a `HostReply`
(a value, or a failure carrying its Node `code`), and `HostEvent`s for a running process's
output and exit. `serveHostCall` and `createHostServer` answer calls from a host;
`createRemoteHost` builds a host that sends every operation as a call. One protocol serves two
places:

- **A pane process.** It holds no host, so it asks the kernel: `KERNEL.hostCall(hostId, call)`
  and the `onHostEvent` event, wrapped by `kernelHost` into the same `Host` an in-process pane has.
  The git, terminal and agent chat services take a host id with each call (git) or
  with each start (terminal and chat) and run there. The kernel gives each calling pane process its
  own `KERNEL` instance (`ServiceRegistry.provideScoped`, told by the service gateway when that
  process ends): what it started on a host sends its output only to it, and is stopped when the
  process crashes or is stopped, as a local child's is with its parent.
  This machine's host is the exception: the terminal and chat services run it in their own
  process (`createLocalHost` from `@pane-ade/sdk/server`), so a local PTY or agent is its child, ends
  with it and never crosses a channel, and starts from the environment the process was given, which carries
  the server's address. The terminal starts every shell the same way, whichever host: one
  `startSession(host, ...)`, one directory check through `host.fs`, one shell choice (`config.shell`
  on this machine's host, the host's own `shell` elsewhere).
  The agent chat does the same: one connector starts every agent through its `Host`, and the
  files it reads and writes are that host's (`host.fs`). The one difference by host is the default
  backend, because a bundled adapter is a file of this machine: this machine's host runs
  it, and any other host runs the adapter that is part of its helper's own program
  (`<helper> agent-claude` or `agent-codex`, `Host.helper`), told to start the `claude` or `codex` the
  user has on their login PATH there (a host without one fails the chat with a message naming the host).
  The helper never carries or downloads an agent program: it only runs the host's own `claude` or `codex`
  (found with `command -v`), and a build test fails if the Codex download is in its bundle.
  Both adapters apply the host's managed policy variables (`applyManagedPolicyEnv`) before they serve.
  A host with no helper is asked for the adapter (`claude-agent-acp` or `codex-acp`) on its login PATH.
- **A machine reached over SSH.** `packages/kernel/host` starts `ssh host <helper>` and speaks the
  protocol one JSON message per line (`lines.ts`). The helper (`helper-main.ts`) serves its own
  machine's host, answers each call without waiting for the one before, and stops every process and
  command it started when its input ends or it is signalled, so a dropped connection leaves nothing
  running. `connectSsh` copies the helper of the right build (named by its content, `dist/host/helper-id`) and platform to a host that lacks it, and refuses a helper that speaks another protocol or is another build. A Windows host is found by asking it first (a POSIX shell fails `powershell` at once, while PowerShell takes about 14 s to say `sh` is not found; the probe is bounded, and a host's kind is remembered for the process so a reconnect to a POSIX host skips it): its commands travel as `-EncodedCommand` scripts, which `cmd` and PowerShell start alike, and the helper goes by `sftp`, because the login's PowerShell may be in constrained language and cannot read binary input (`ssh-windows.ts (./packages/kernel/host/src/ssh-windows.ts:1)`). The upload has a name of its own per attempt (`<helper>.<token>.part`, given to `sftp` relative to its root, the user's profile), is checked against the local helper's size and SHA-256 on the host (`Get-FileHash` runs in constrained language) before the rename, and is removed on any failure; a rename that fails because the helper is already there (another connection finished first) is accepted. A `helperPath` with a drive or UNC prefix is run through PowerShell, and a `~` form is run the way the host's kind says. A Claude chat on a Windows host finds `claude.exe` with `where.exe`. `isWindowsPath` (`wire-path.ts (./packages/kernel/core/src/wire-path.ts:1)`) is the one test of whether a path is a Windows one. The helper's bundle holds the `codex-acp` adapter, whose code names `@openai/codex/bin/codex.js` as the fallback when `CODEX_PATH` is not set; the helper always sets it and the package is not in the bundle, so the fallback fails instead of running a program (`host-contents.test.ts (./scripts/build/host-contents.test.ts:1)` allows that one string inside the adapter's module and nothing outside it).
  The helper is one compiled program that also carries the agent adapters as its `agent-claude` and
  `agent-codex` commands (`scripts/build/host-entry.ts`), so a host is sent one file and holds one Bun runtime.

A host owns the user's shell and login environment (`Host.shell`; a process it starts begins from
the environment their login shell sets up), so a terminal, a task, `git` and an agent all find the
programs the user has in a terminal there, and none picks a shell or probes `$SHELL` of its own. The
local host starts processes from this server's own environment. A helper over SSH is started by `ssh`
with only the bare environment `ssh` gives a command, so at start, once and before it serves its first
call, it runs its own program through the user's `$SHELL -l -c` in a mode that prints its environment
(`login-environment.ts`), and every process it serves starts from that. When the login shell fails, is
too slow (8 s) or prints nothing usable, the helper still serves, from the environment it was started
with, and says so in its hello (`environment.captured: false` with the reason); the server logs one
warning naming the host and the reason.

A `HostLink` says when it is gone (`onClose`): every process running on that host then ends once, with
`code: null` and `signal: HOST_CONNECTION_LOST`, which means "unknown, and maybe still running there", and every
later call fails with the link's reason.

`createConfiguredHostLookup` is the lookup the server uses: it connects a configured host when it is
first asked for, shares one attempt among concurrent callers, drops a lost connection so the next ask
reconnects, and ends the connection of an entry that was edited or removed. A workspace whose host is
not configured is an error, never a fall back to this machine.

A host also watches directories (`HostFs.watch`): the host starts the system's own watch (inotify,
FSEvents) and says which entry changed, over the wire as `watch` and `unwatch` calls and `changed` and
`watchEnded` events, so a helper on another machine watches its own disk and nothing is polled. A host
that cannot watch a directory rejects, with the Node `code`, instead of watching nothing. `HostWatchSet`
keeps one watch per directory on a host for whoever asks, forgets a watch that ended by itself (the
connection was lost) and reopens it on the next `sync`. The explorer's folder watcher and the kernel's
file watcher (live reload of an open file) both run on it, in the host their workspace is bound to, so
a `~` in a watched path is that host's home and the same path on two hosts is two watches. A connection
that ends stops its watches, as it stops its processes.

Search runs ripgrep on the host the workspace is bound to: the ripgrep that ships with the server on the
local host, and on any other the ripgrep its helper carries (one per helper target, the same version
everywhere). The helper unpacks it once to `~/.cache/pane-ade/bin/rg-<12 of its SHA-256>[.exe]` before it says hello
(`unpack-ripgrep.ts (./scripts/build/unpack-ripgrep.ts:1)`: a file there is run only when its SHA-256 is the embedded one, the copy is made
in a private folder and renamed into place, and nothing is written again when it matches; an `rg` an earlier build left under its old name is removed) and gives the path as
`Host.ripgrep`. An `rg` on the user's login PATH is not used while the helper has its own: a search must give the same answer on every host, whatever the user installed,
and a PATH `rg` can be any version or a shell alias. The cache and `bin` folders must belong to the user and not be writable by others on POSIX (a `bin` that is open is made `0700`; one that belongs to another user fails the unpack). The hash is checked once at unpack, not before each run of the program: the folders are closed to others, so only a process of the same user could swap the file in between, and that process could run anything the user can. Only a helper that could not unpack its ripgrep (including a refused folder) (the connection warns why) falls back to the `rg` on the
login PATH, and a host with neither fails the search with a message that says so and names the host. A Windows host's `--json` hit paths keep `\`, which search reads as wire paths (`C:/...`) because its home has a drive. The configured ignore patterns are written once to a file
under `~/.cache/pane-ade` on that host (written beside it and renamed, so a running search never reads a
partial file) and handed to ripgrep with `--ignore-file`. The service's index is kept per host, root and
rule set. `HostRunOptions.maxOutputBytes` caps what a command that runs to completion may print (git uses
it): a command that prints more is stopped and fails with `ENOBUFS`.
