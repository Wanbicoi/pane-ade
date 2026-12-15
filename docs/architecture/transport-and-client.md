# Composition roots, transport and the client runtime

Part of [Architecture overview](../architecture.md). Read when you wire panes into an app, change the wire, or touch client state.

## Composition roots

One generated registry per layer. `bun run fix` reads the pane
manifests and writes all three; the `registry` gate step fails the gate when they
are stale.

| Kind                | Location                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Shared registry     | [packages/apps/composition/src/shared/registry.generated.ts](../../packages/apps/composition/src/shared/registry.generated.ts) |
| Client registry     | [packages/apps/composition/src/client/registry.generated.ts](../../packages/apps/composition/src/client/registry.generated.ts) |
| Server registry     | [packages/apps/composition/src/server/registry.generated.ts](../../packages/apps/composition/src/server/registry.generated.ts) |
| Kernel catalog      | [packages/apps/composition/src/shared/kernel](../../packages/apps/composition/src/shared/kernel)                               |
| Config sections     | [packages/apps/composition/src/server/config](../../packages/apps/composition/src/server/config)                               |
| Migration set       | [packages/apps/composition/src/server/migrations](../../packages/apps/composition/src/server/migrations)                       |
| Event catalogs      | `packages/apps/composition/src/{client,server}/events.ts`                                                                      |
| Client boot         | [packages/apps/client/src/boot.ts](../../packages/apps/client/src/boot.ts)                                                     |
| Service composition | [packages/apps/server/src/services.ts](../../packages/apps/server/src/services.ts)                                             |
| CLI composition     | `packages/apps/cli/bin/cli.ts`                                                                                                 |
| Server transport    | `packages/apps/server/src/{ws,rest,index}.ts` + tRPC router in `@pane-ade/composition/server`                                  |
| Web app             | `packages/apps/client` — boot and pane composition over `@pane-ade/shell`; no server or DB imports                             |

The generated files export raw arrays only: `SHARED_MANIFESTS`,
`CLIENT_MANIFESTS`, and `SERVER_MANIFESTS`. Composition happens at the
consumer:

- `composition/src/shared/catalog.ts` composes `KERNEL_MANIFEST` with
  `SHARED_MANIFESTS` into a `Catalog` (`panes`, `commands`).
  `createComposition` creates one per boot and passes it down; no module holds a
  process-wide registry.
- `composition` maps `SERVER_MANIFESTS` for config sections, migrations,
  routers, and server contributions.
- The client root iterates `CLIENT_MANIFESTS`.

The server root still constructs concrete services in `services.ts`; the
manifests then supply activation, routers, content routes, publishers, pane
runtimes, and pane-close hooks. Adding a pane with a server port is a
package, a codegen run, and any genuinely new service construction. The server
does not import `@pane-ade/composition/client`; config validation reads
`SERVER_MANIFESTS`.

## Transport

Two planes, one rule: **commands travel over tRPC HTTP, pushes travel over
the socket, content travels over HTTP.**

| Plane         | Transport             | Carries                                                                                   |
| ------------- | --------------------- | ----------------------------------------------------------------------------------------- |
| Control plane | tRPC over HTTP        | procedures (`pane.create`, `terminal.start`, `search.files`, `explorer.list`) and results |
| Server pushes | WebSocket push frames | pushes (`state.snapshot`, `state.panes`, `terminal.output`, `explorer.changed`)           |
| Data plane    | HTTP                  | static bundle, file content, custom CSS, health                                           |

- Push frames are `{method, params}`; they never receive a reply.
- Errors go back to the caller as tRPC errors. They
  are never broadcast, so one client's failure cannot desynchronize another.
  Error toasts are client-local: a push never carries an error, and one client's
  toast is not shown to another. The one-reporter policy is in
  [errors.md](../errors.md).
- Pushes leave over a single ordered socket, which is what the state channel's
  `rev` scheme assumes.
- File bytes stay on HTTP so a large read cannot queue ahead of PTY output on
  the interactive stream, and so the browser's cache, gzip, and content-type
  handling apply.
- The server pushes `state.config` and `state.snapshot` when a client opens,
  so a reconnect needs no request and boot is a single round trip.
- Config is not state: `state.config` carries `keymap`, `sections`, and the
  custom-CSS flag, and config reloads push only that message. The state
  snapshot stays pure workspace/pane/layout/agent state.
- Layout travels as surfaces. The snapshot holds `surfaces` (every surface by id) and every
  pane; a change pushes `state.panes` (keyed by `surfaceId`) and `state.surface` (one surface
  and its `layoutError`, set for a workspace surface only), and a removed workspace's surface
  pushes `state.surfaceRemoved`. `surface.get` and `surface.set` read and write one surface;
  `pane.create`, `pane.list` and `pane.closeAll` take a `surfaceId` (a workspace id is one).
- A floating window is a surface of kind `float` and rides the same pushes: its `state.surface`
  comes before its `state.panes`, so the store files the panes with the dock's (`surfacePanes`) and not
  under a workspace, and an emptied float pushes `state.surfaceRemoved`. Procedures: `pane.moveToFloat`
  (`paneId`, `layoutTabId?`) opens a float for a pane or layout tab; `float.setGeometry`
  (`surfaceId`, `dx`, `dy`, `width`, `height`) clamps, stores and answers with the stored surface, and
  `float.raise` answers with the surface raised above the others (nothing is written for the top
  one); `float.closeAll` closes every float pane and deletes the floats that cannot be read, and
  answers with the number of panes closed. `FloatingLayer` moves and resizes a window on the element while the pointer is down and sends
  `float.setGeometry` once on release; the answer, and the push, win over what the drag drew.

### Push vocabulary

Three layers, three words — do not collapse them:

- **fact** — a domain event, e.g. "agent finished". Emitted by the owning domain.
- **push** — a one-way server→client message over the socket (`state.agents`,
  `terminal.output`). This is the wire contract's word, and it lives in
  `@pane-ade/protocol/src/push.ts` for the kernel topics. Pane pushes carry their
  schema in the pane's `shared/` and pass it to the seam.
- **notification** — a user-facing toast/tray item ("agent finished"). A future
  `packages/panes/notifications` concern, derived from pushes; it is _not_ a wire
  concept.

"events" is deliberately not used for the wire plane: it is already overloaded
(`EventBus`, `TerminalManager.events`, lifecycle hooks), and the duplicate
`APP_EVENTS`/`CLIENT_EVENTS` catalogs existed because of that ambiguity.

Push payloads are validated at the transport seam with the schema the consumer
passes to `push.on(name, schema, handler)` — mirroring tRPC's `.input(schema)`.
The socket itself stays generic `(string, unknown)`; the schema never lives in
the transport.

## Client runtime

The browser client is one bundle, not a set of import-time singletons. `main.tsx`
creates a `UiClient` (the shell store, push table, WebSocket transport and tRPC
client); `boot` composes the pane registry around it with
`createClientRuntime`; `ClientProvider` puts the result in React scope. A second
runtime gets a second bundle: it shares no push handlers and no socket.

What each side uses:

| Caller                       | Reads state                                  | Registry / transport                          |
| ---------------------------- | -------------------------------------------- | --------------------------------------------- |
| Shell components             | `useClientState(selector)`                   | `useClient()` (runtime, store for writes)     |
| Pane components              | `useClientState(selector)`                   | `useClient()` (commands, panes, open helpers) |
| Pane command handlers/events | `clientState()`, `subscribeClient(listener)` | `useClient()` passed from the component       |
| Pane pushes                  | —                                            | `ctx.onPush(method, schema, handler)`         |

The store object is not exported from `@pane-ade/ui`. Kernel helpers that run outside
React (`workbench`, command handlers, file-link opening) resolve the runtime
installed at composition through `activeClient()`, because there is no tree to
read a context from; that pointer is set once per shell, never at import time.
`PaneAdeSocket.close()` drops the transport and stops the reconnect loop, and the
shell's socket bridge calls it on unmount.
