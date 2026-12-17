# The pane SDK and pane anatomy

Part of [Architecture overview](../architecture.md). Read when you write or change a pane package, or need what `@pane-ade/sdk` offers.

## The pane SDK

`@pane-ade/sdk` is a curated facade, not a barrel:

```json
"exports": {
  ".": "./src/shared/index.ts",
  "./client": "./src/client/index.ts",
  "./server": "./src/server/index.ts"
}
```

- **Shared**: `PaneManifest` (`id`, `version`, `contract`, pane definitions,
  command declarations), `CONTRACT_VERSION`,
  compatibility, `Storage`, `DisposableStore`, `FileHit`.
- **Client**: `ClientManifest`, `ClientContext`, `PaneView`, command handlers,
  search providers, `ResultKind`.
- **Server**: `ServerManifest`, `ServerContext`, config declarations,
  `PaneRuntime` (a pane package's process-side behavior for its panes), tRPC routers,
  plain handler functions behind procedures (pane-owned request handlers
  with zod input schemas), `PanePublisher` (server→client pushes),
  and `ServerRoute` (a pane-owned HTTP content route).

Excluded on purpose: the store object, the socket, the push table, the tRPC
client, `createClientRuntime`, React runtime imports, `node:*`, `@pane-ade/db`, and
services. A pane reads shell state through `useClientState`/`clientState`,
subscribes with `subscribeClient`, and reaches the composed registry through
`useClient()`; the runtime itself is supplied by the composition root.

## Pane anatomy

A pane package is one npm package with up to three ports:

```text
packages/panes/terminal/
  package.json          # "./" -> shared, "./server" -> server, "./client" -> client
  tsconfig.json         # shared + server, no DOM/JSX
  tsconfig.client.json  # shared + client, DOM + JSX
  src/shared/manifest.ts    # id, version, contract, panes, commands
  src/server/manifest.ts    # ServerManifest: config, migrations, router, routes, activate
  src/client/manifest.tsx   # ClientManifest: views, handlers, activate
  src/server/           # services, migrations, handlers, runtime, routes
  src/client/           # view components, stores, client helpers
```

- `shared/manifest.ts` declares the pane id, contract version, pane
  definitions, and command metadata. Both sides read it.
- `server/manifest.ts` is the `ServerManifest`: it spreads the shared
  manifest and adds the process-side contributions — config section,
  migrations, tRPC `router`, HTTP `routes`, `publishers`, `paneRuntimes`,
  `onPaneClose`, and activation. Behaviour lives beside it in `server/`.
- `client/manifest.tsx` is the `ClientManifest`: it spreads the shared
  manifest and adds `views` keyed by the shared pane types, command handlers,
  search providers, and activation. It uses `commandHandlers`
  to avoid colliding with the shared `commands` metadata.

A pane package's `index` files re-export its port's public surface: the
manifest plus the shared params and helpers the port exposes. Config schemas
stay beside the pane's server manifest declaration.

Most panes have all three ports. `web` has two: `shared` + `client` only
(`hasServer: false` in `composition`'s generated port table) — a sandboxed
iframe needs no process side, so there is no `./server` export and nothing for
`services.ts` to wire. The built-in views (`agents`, `workspaces`) live in the
client app because they render kernel-owned state.

A pane never imports another pane's package. It reaches a declared
dependency through that pane's contract, as `@pane-ade/contracts/<id>` (see
[Services and pane processes](./services.md#services-and-pane-processes)). `server`
never reaches `client`; `client` never reaches `server`, `@pane-ade/db`, or
`@pane-ade/server`. `shared` is contract only.

## The pane contract version

A pane declares the contract it was built against as `"major.minor"` in its `package.json` (`"contract": "1.0"`). `CONTRACT_VERSION` is what this pane-ade provides. A pane loads when it shares the major and the host's minor is at least the pane's: the rule a service contract follows (`contractCompatible`), so panes and services answer one question one way. A refused pane keeps its folder, data and layout entries; the message names both versions and says who has to move.

- **Minor** for a change that only adds: a new export, a new `ctx` method, a new optional field. An old pane keeps working.
- **Major** for a change that removes or changes something a pane can already use: an export, a signature, a field's meaning, a manifest key. Every pane built for the old major is refused until its owner updates it.
- **Declare the lowest minor you need.** A pane that uses nothing added after `1.0` declares `1.0` and loads on every `1.x`.
- **The gate.** `packages/sdk/pane-api/` holds one file per import path (`sdk.md`, `sdk-client.md`, `sdk-server.md`, `ui.md`) listing what it exports, as declarations without bodies or comments, taken at the contract version the files name; the declarations an export names sit once beside the exports. `bun run verify` (step `pane-api`) fails when an export was removed or changed without a new major, or added without a new minor; set `CONTRACT_VERSION` in `packages/sdk/src/shared/manifest.ts`, then run `bun run fix` to write the snapshot. The names in a signature are followed through this repository's packages, so a type a signature names is held to the same check as the export. An interface or object type that gains only optional members, or a function or method that gains only trailing optional parameters, needs a minor; a required member, a changed type, a reordered member or a removal needs a major. It does not read types from installed libraries (`zod`, `kysely`, `react`), nor the service contracts of `@pane-ade/contracts/<id>`, which carry their own major and minor. Held to the snapshot `main` has, so a branch needs one bump however many exports it adds.
