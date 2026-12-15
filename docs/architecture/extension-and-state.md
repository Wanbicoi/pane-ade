# Extension points, state ownership and boundaries

Part of [Architecture overview](../architecture.md). Read when you add an extension point, decide who owns state, or hit a boundary check.

## Extension points

An extension point is real only when the kernel can call it without knowing
which pane implements it.

| Extension point  | Kernel contract                     | Composed in                                               | Implemented by                                                                                                         |
| ---------------- | ----------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Pane type        | `PaneDefinition`                    | `@pane-ade/composition` (`Catalog.panes`)                 | terminal (terminal + panes), editor (editor + markdown + diff), media (image + video), search, web, explorer, built-in |
| Pane view        | `PaneView` / `ClientManifest.views` | `@pane-ade/ui` runtime (`createClientRuntime`)            | terminal (terminal + panes), editor (editor + markdown + diff), media (image + video), search, web, explorer, built-in |
| Pane config      | `configSchema` / `defaultConfig`    | `@pane-ade/composition` (`parsePaneConfig`)               | each pane package                                                                                                      |
| Pane lifecycle   | `ClientContext` / `ServerContext`   | `@pane-ade/ui` runtime / `ServerManifest.onPaneClose`     | terminal, editor, media, explorer, web                                                                                 |
| Pane runtime     | `PaneRuntime`                       | `ServerManifest.paneRuntimes`                             | terminal                                                                                                               |
| Pane handler     | plain functions + zod input schema  | `ServerManifest.router`                                   | terminal, search, explorer                                                                                             |
| Pane push        | `PanePublisher`                     | `ServerManifest.publishers` + `events.ts`                 | terminal, explorer                                                                                                     |
| Pane content     | `ServerRoute`                       | `ServerManifest.routes` + `rest.ts`                       | media (file bodies are app-owned; panes may still contribute routes)                                                   |
| Pane state       | manifest + per-pane stores          | pane `src/client`                                         | terminal, editor, media, search, explorer                                                                              |
| Search provider  | `SearchProvider`                    | `@pane-ade/ui` runtime + `ClientManifest.searchProviders` | commands, workspaces, files, panes, agents                                                                             |
| Keymap scope     | `KeyBinding.scope`                  | UI keymap + config                                        | terminal bindings, user config                                                                                         |
| Config section   | `ServerManifest.config`             | `@pane-ade/composition/server`                            | terminal, search, explorer                                                                                             |
| Command          | `CommandMeta` + validator           | `@pane-ade/composition` + `@pane-ade/ui` runtime          | terminal, editor, media, search, web, explorer, workspace, kernel                                                      |
| Migration        | `ServerManifest.migrations`         | `@pane-ade/composition/server`                            | workspace, layout, agents, terminal; kernel `0006_feature_kv`                                                          |
| Agent producer   | `OscReport` (terminal contract)     | `apps/server/src/agent-signals.ts` (composition)          | terminal stream filter                                                                                                 |
| Pane status      | `PaneStatusHook`                    | `@pane-ade/ui` runtime (`usePaneStatus`)                  | agents                                                                                                                 |
| Bar widget       | `BarWidget`                         | `ClientManifest.barWidgets` + shell bar                   | agents (`agents.dots`)                                                                                                 |
| Close successor  | `CloseSuccessor`                    | `@pane-ade/ui` runtime (`closePanes`)                     | navigator                                                                                                              |
| Selection source | `SelectionReader`                   | `@pane-ade/ui` (`useSelectionSource`)                     | terminal, editor, review, agent chat (other panes fall back to the browser's selection)                                |
| Selection action | `CommandMeta.selection`             | shell selection toolbar                                   | search (`search.selection`), agent chat (`acp.quoteSelection`)                                                         |

Selection actions work like bar placements: the kernel carries the `selection`
field and the shell's toolbar shows every command that has one, so the shell
names no action. A pane's view reports what is selected in it through
`useSelectionSource`, which it needs only when the browser does not see the
selection (a canvas, an editor's own state) or when it can say more than the
text (a file and its lines). The toolbar reads a selection on demand, when the
pointer is released, the browser's selection changes or a view says its own did,
never on every keystroke. A key binding for a selection action reaches the
handler without a selection; the runtime hands such a call to the toolbar, which
reads the focused pane's selection and asks for the note first when the action
wants one. After an action runs, the toolbar stays away from that same selection
until it changes.

## State ownership

Every piece of state has exactly one owner, and ownership includes schema,
migration, deletion, and failure handling.

| State                       | Owner                     | Storage                             | Rule                                                                  |
| --------------------------- | ------------------------- | ----------------------------------- | --------------------------------------------------------------------- |
| Pane identity and placement | core                      | `panes` columns + its tab row       | Core may delete without knowing the pane                              |
| Surfaces                    | layout (`SurfaceService`) | `surfaces` row + `surface_nodes`    | A pane names its surface; the dock's rows are seeded once from config |
| Config (user intent)        | pane schema, core storage | `panes.config` JSON                 | Validated by `PaneDefinition.configSchema`                            |
| Durable pane data           | pane                      | `feature_kv` keyed by pane id       | `Storage` on `ServerContext`                                          |
| Durable runtime data        | pane                      | pane table keyed by `pane_id`       | `ON DELETE CASCADE` or an `onPaneClose` hook                          |
| Ephemeral view state        | pane                      | client memory, scoped by pane id    | Not in the server snapshot                                            |
| Pane view state             | pane writes, client store | server memory, relayed `state.view` | Not in config, the snapshot or `rev`; forgotten with the pane         |
| Derived views               | core                      | projected                           | Never persisted by a pane                                             |

Consequences:

- `config` is intent, not live state. Cursor position, scroll offset, and
  process status stay out of it, or every change would churn revisions and
  rebroadcast layout.
- The server snapshot carries only what is needed to rebuild the UI after
  reload; everything else is local or fetched on demand.
- Every pane-contributed row needs a delete path even if the pane goes
  away: `ON DELETE CASCADE`, or an `onPaneClose` hook composed into
  `paneCloseHooks` and run by the core under the workspace lock.
- "Pane owns its state" means schema and accessors, not a store per pane.

## Boundaries

The enforced subset lives in [`dependency-cruiser.cjs`](../../scripts/check/dependency-cruiser.cjs),
[`scripts/check/layers.ts`](../../scripts/check/layers.ts),
[`scripts/check/kernel-vocabulary.ts`](../../scripts/check/kernel-vocabulary.ts), and
[`scripts/gen/css-hooks.ts`](../../scripts/gen/css-hooks.ts). All run in `bun run verify`.

- **Kernel never imports a pane.** Kernel is `packages/kernel/*` and
  `packages/sdk`: none of them imports `packages/panes/*` or apps.
- **Kernel never names a pane.** No concrete pane type, provider id,
  command id, pane endpoint, or pane config key in kernel
  code. Apply the deletion test: if deleting a pane would force an edit in
  `kernel/` or `sdk/`, that code belongs to the pane.
  The vocabulary check derives pane terms from `packages/panes` and scans
  kernel plus non-composition app string literals. It also reads declared names
  (types, fields, constants, functions), comments and template-literal text for a
  pane id or pane type as a whole word (`useTerminalSession` has the word
  `terminal`), where ids that are ordinary English (`web`, `media`, `search`,
  `terminal`) count in a name but not in prose. Allowlist a deliberate
  exception only, with a reason, in
  [`scripts/check/kernel-vocabulary.allowlist.ts`](../../scripts/check/kernel-vocabulary.allowlist.ts).
- **Panes reach the kernel through the SDK.** A pane never imports a kernel
  package directly. `PANE_KERNEL_EXCEPTIONS` in the lint config lists known
  gaps; it is currently empty.
- **Panes import each other only through `@pane-ade/contracts/<id>`**, and only
  when declared in `PANE_DEPENDENCIES` (today: explorer on git, agents on git
  and terminal). A contract is the provider's pure `src/shared/contract` folder
  (zod, `@pane-ade/sdk`, its own files and the contracts of the panes it depends on). The matching service is reached by
  key through the scoped access a manifest hook receives, and is declared in the
  manifest as `requires`. Naming another pane's command ids or
  pane types as plain strings in user config is fine: the vocabulary check scans
  only kernel and app code. Defaults do not: a command publishes a `bar`
  placement and the bar composes it from the registry (see
  [placement.md](../placement.md)).
- **Server never reaches client.** No `server` port imports a `client` port,
  `@pane-ade/client`, or `@pane-ade/ui`.
- **Client never reaches server.** No `client` port imports a `server` port,
  `@pane-ade/server`, or `@pane-ade/db`.
- **Shared is pure.** No client, server, or app imports.
- **Only composition plus the app roots name concrete panes.** `@pane-ade/composition/client`,
  `@pane-ade/composition/server`, `@pane-ade/composition` (port table), the server service
  composition (`packages/apps/server/src/services.ts`), the client registry
  (`packages/apps/client/src/boot.ts`), and the CLI.
- **Contracts are additive.** Add a contract generation when one changes
  incompatibly; `CONTRACT_VERSION` guards the pane manifest, and a user
  pane with another number is refused with a message.
- **Pane failure is contained.** An unknown pane type renders a placeholder,
  and one broken pane does not break the layout. A user pane that fails to
  load never stops the app: the built-in it would replace stays.
- **Styling goes through `data-pane-ade-slot`.** The slot names are generated into
  [css-hooks](../gen/css-hooks/); a rename is a reviewed change.
- **Names describe the pane, not the code shape.** An interface is named
  for what the user gets (`ServerRoute`), not how it is wired
  (`HttpHandler`).
