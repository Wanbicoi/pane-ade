# Architecture overview

pane-ade is a **microkernel** (plug-in) architecture: a small kernel owns
mechanisms, lifecycle, and contracts, and independent panes add capabilities
against those contracts. Built-in panes are workspace packages compiled with
the app. A user can also drop a pane into their config folder, which replaces
a built-in or adds to them at startup: see [loader.md](./loader.md). Where code
goes is decided by [placement.md](./placement.md).

This document is orientation to the architecture: the vocabulary, the layers,
and what each part owns.

## Vocabulary

| Term                 | Meaning in pane-ade                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Kernel / core**    | The stable part every pane package depends on. Owns mechanisms, lifecycle, and the contracts.                                                     |
| **Pane package**     | An independently changeable package that adds a capability and owns its policy, UI, config schema, and data. Formerly "feature" and "module".     |
| **Extension point**  | A named place where pane packages plug in: pane type, pane view, search provider, keymap scope, config section, lifecycle hook.                   |
| **Contract / SDK**   | `@pane-ade/sdk`, the versioned interface a pane package implements or consumes. The wire protocol (`@pane-ade/protocol`) is a different contract. |
| **Composition root** | The one place where pane packages are registered and wired. It may depend on everything; the kernel may not.                                      |
| **Port**             | One half of a pane package: `shared` (contract), `server` (process side), or `client` (browser side).                                             |

## Layers

```text
packages/
  kernel/                      mechanisms and capabilities, no product nouns
    core/                      @pane-ade/core           vocabulary
    db/                        @pane-ade/db             substrate
    protocol/                  @pane-ade/protocol       wire contract
    layout/ workspace/ config/ @pane-ade/layout, @pane-ade/workspace, @pane-ade/config   kernel services
    search/                    @pane-ade/search         file and text search, a supervised child process
    loader/                    @pane-ade/loader         user pane discovery, supervision, bundling
    ui/                        @pane-ade/ui             browser host: the SDK's client runtime (`@pane-ade/ui`, for panes) and the shell's half (`@pane-ade/ui/host`)
    shell/                     @pane-ade/shell          shell chrome that projects kernel state: dock layout, bar, workspaces pane, search pane, doctor pane
  sdk/                         @pane-ade/sdk            pane contract
  panes/
    terminal/ editor/ media/ explorer/ web/ acp/
    agents/                    @pane-ade/panes-agents agent records, pane, counts pane, search
    git/                       @pane-ade/panes-git   the published git contract, the diff pane and its server
  apps/
    composition/               @pane-ade/composition    generated registries, config, migrations: the one place that names panes
    client/ server/ cli/       @pane-ade/client, @pane-ade/server, @pane-ade/cli
```

The kernel has no product nouns. Panes own policy and domain behavior and
reach the kernel only through `@pane-ade/sdk` and, on the client, `@pane-ade/ui`.
The two are one contract in two halves: `@pane-ade/sdk/client` holds the types a pane
hands to the host (manifest, opener, provider, status hook), and `@pane-ade/ui` is the
running host a pane calls (`workbench`, `notify`, tRPC helpers, state hooks, UI
primitives). The loader serves exactly that entry to user panes. The shell's half of
the host (runtime creation, dock state, the notification stack) is `@pane-ade/ui/host`,
which no pane imports (`pane-no-ui-host`). Composition and the apps are allowed to
know everything; they stay small: boot, registries and glue, while shell chrome lives in
`@pane-ade/shell`.

## Core vocabulary

`@pane-ade/core` holds vocabulary that two or more layers need and that no lower
package can own. The rule is deliberate: a type used by one layer stays there,
and a type a package below core could own belongs there instead.

[`types.ts`](../packages/kernel/core/src/types.ts) is a barrel; the types
are grouped by domain in `workspace.ts`, `pane.ts`, and `layout.ts`.
Consumers keep importing from `@pane-ade/core` or `@pane-ade/core/types`, so moving a type
between those files is not an API change.

`Workspace`, `Pane`, and the layout tree are consumed by domains,
panes, the protocol, and both apps, and no package below core owns them.

The agent reporting vocabulary (`AgentState`, `AgentKind`, `OscReport`) is not
core. The terminal publishes it in its contract (zod schema, derived types) and
the agents pane imports it from `@pane-ade/contracts/terminal`. The agent record
view and everything else lives in `@pane-ade/panes-agents`.

## Parts

Read a part only when its trigger applies.

| Part                                                                                          | Read when                                                                  |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [The pane SDK and pane anatomy](./architecture/sdk-and-panes.md)                              | you write or change a pane package, or need what `@pane-ade/sdk` offers    |
| [Services, pane processes and hosts](./architecture/services.md)                              | a pane runs a child process, calls a service, or runs on another host      |
| [Composition roots, transport and the client runtime](./architecture/transport-and-client.md) | you wire panes into an app, change the wire, or touch client state         |
| [Layout: stacks, the dock and the bar](./architecture/layout.md)                              | you change stacks, the dock, tabs or the bar                               |
| [Extension points, state ownership and boundaries](./architecture/extension-and-state.md)     | you add an extension point, decide who owns state, or hit a boundary check |
