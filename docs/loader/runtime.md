# Boot, process model and services

Part of [Pane loader](../loader.md). Read when you change how a pane boots, runs as a process, or calls a service.

## Boot sequence

1. `loadPanes` (server) reads the raw config for `userPanes` before anything
   is validated, because panes add pane types, commands and config sections.
2. Discovery validates each folder's `pane-ade` manifest. A bad folder is reported to
   the log and skipped. A contract the host does not provide (another major, or a
   higher minor) is refused with a message that names both versions and says who
   has to move ([the contract version](../architecture/sdk-and-panes.md#the-pane-contract-version)).
3. Classification: a pane with `slot` loads only when `userPanes.slots[slot]`
   names it; one without loads unless in `userPanes.disabled`. An id that equals a
   built-in is invalid, so replacing is always explicit. `--safe` /
   `PANE_ADE_SAFE_MODE=1` loads nothing.
4. Per pane, in order: import the shared manifest in-process, pre-bundle the
   client with Bun, then spawn the server entry in a child process and wait for
   its `ready`. Any failure is recorded and that pane is skipped, so the
   built-in it targeted stays.
5. Panes install into the shared catalog and the server manifests one at a
   time. A collision (a duplicate pane type or command) drops only the offender.
6. Config is validated against the resulting registries, then services start and
   the workspace bridge is bound to the child processes.
7. The browser lists `GET /api/user-panes`, imports each client bundle, installs
   its manifest into the client catalog, and composes the runtime. A bundle that
   fails in the browser is reported to the log and skipped.

## Process model

| Port   | Where it runs                                       | Why                                                                             |
| ------ | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| shared | kernel process (imported)                           | pane definitions carry a schema (`configSchema`) the kernel needs synchronously |
| server | one child process per pane, JSON-RPC 2.0 over stdio | crash and hang isolation, restart by respawn                                    |
| client | the browser, bundled by the host                    | React, `@pane-ade/ui` and the SDK are shared via an import map                  |

The shared port is the one place user code runs inside the kernel process, at
import time. It is meant to be pure data, but nothing enforces that. A child
process is crash isolation, not a sandbox: a pane can read any file the user
can. Capabilities are disclosed, not enforced.

### In a compiled binary

The same loader runs inside the single binary (`single-binary.md (./docs/plans/single-binary.md:1)`), where the host's own packages are modules of the binary and not files:

- A child is the binary's own `child` command, as from source. A user pane's server entry is still a file in the config folder, and the child imports it and runs in that file's folder, as from source.
- A pane's imports of `@pane-ade/sdk`, `@pane-ade/sdk/server`, `@pane-ade/core` (and its subpaths), `kysely` and `@pane-ade/contracts/<id>` are answered from the binary by a runtime plugin (`embedHost`, `embedded.ts (./packages/kernel/loader/src/embedded.ts:1)`), so a pane and the host share one copy. The browser stubs for `react`, `@pane-ade/ui` and `@pane-ade/sdk` take their export names from a list made at build time.
- The sources of `@pane-ade/sdk`, `core`, `protocol` and `ui`, the built-in contracts (`@pane-ade/contracts/<id>`) and the `.d.ts` files of `kysely` are written to `<config>/node_modules/` when the server starts, where `linkHostPackages` links the repo's packages from source, so an editor's types for them work without the repo. A pane's own dependencies (zod, say) still need `bun install` in its folder, and their types are not written.

### Server child protocol

Requests, kernel to child: `pane.call {method, params}`, `pane.http
{request}`, `pane.shutdown`, and for services the child serves
`pane.service.call`, `pane.service.subscribe`, `pane.service.unsubscribe`.
Pushes: `pane.closed`, `pane.config {section}`,
`pane.service.event`, `pane.service.resync`. Child to kernel, requests:
`kernel.workspaces.list`, `kernel.workspaces.resolve`, and for services it uses
`kernel.service.call`, `kernel.service.subscribe`, `kernel.service.unsubscribe`.
Pushes: `pane.ready` (with the service ids it serves), `pane.failed`,
`pane.publish`, `pane.log`, `pane.service.event`. Either side sends
`$/cancel {id}` to abort a request. A subscriber picks its subscription id and
registers it before sending the request, because an event can arrive in the same
read as the reply.

`console.log` in the child is redirected to stderr, and non-protocol stdout
lines are logged rather than parsed, so a stray log never corrupts the stream.
`workspaces.resolve` resolves a relative path from the workspace root and follows
symlinks through the deepest existing ancestor. It does not confine the path:
an absolute path or `..` may leave the workspace.

### Supervision

An unexpected exit restarts the child with doubling backoff (250 ms base). More
than five crashes in 60 s marks it failed. A child that is not ready within 30 s,
or that exits before ready, fails the load. `activate()` must return before the
kernel services exist, so it cannot depend on `ctx.workspaces`.

## Services

A pane declares in its `package.json` `"pane-ade"` block the service ids it
`provides` and the ones it `requires` (it cannot work without them; there is no
optional form). The kernel refuses a call to any other service, and a
pane whose `requires` has no provider is not started; the rest of the app keeps
running.

- **Calling.** `ctx.services.get(KEY)` returns a client typed by the key's
  contract. Calls are async and fail at once with `PROVIDER_UNAVAILABLE` while the
  provider is down; in process, a missing provider throws `ServiceUnavailableError`
  (an `PaneAdeError` with code `SERVICE_UNAVAILABLE`). Subscribing to an event of a
  provider that is not published yet is retried for ten seconds, so a pane may
  subscribe at startup.
  `ctx.onServiceResync(handler)` runs when a service you use restarted or fell
  behind; refetch state there. `KERNEL` (from `@pane-ade/sdk`) gives workspace and pane
  operations the same way: declare `requires: ["kernel"]`. Its pane start and
  restart methods answer a typed result (`PaneStartResult`, `PaneRestartResult`)
  whose `info` and `replay` are the runtime's own; a pane with no runtime gives
  `undefined`, or `null` once the answer has crossed the process boundary.
- **Providing.** `services(ctx)` in `defineServerPane` returns
  `provideService(KEY, implementation)` for each id in `provides`. The key needs a
  contract, because that is what crosses the process boundary. A slot replacement
  lists the built-in's id, imports its key from `@pane-ade/contracts/<id>`, and is
  refused when it was built against a contract with another major version or a
  higher minor than this pane-ade provides.
- **Your own contract.** Put it in `src/shared/contract/index.ts` (zod,
  `@pane-ade/sdk`, files in that folder and `@pane-ade/contracts/<id>` of its dependencies) and export it as `contract` from
  `src/shared/index.ts`. The loader writes `<config>/node_modules/@pane-ade/contracts`
  as one shim per service id, so other panes import it as
  `@pane-ade/contracts/<id>`, like a built-in's.
- **Config.** `ctx.config()` is your own section as the kernel last validated it;
  `ctx.onConfig(handler)` runs on every edit. Other panes' sections are never
  sent.
- **Checking.** `pane-ade check-contract <pane-id>` runs the built-in contract's
  conformance suite against your provider. Git, `explorer.watch`, agents and
  terminal have one.
