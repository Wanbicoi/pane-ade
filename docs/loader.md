# Pane loader

How a user's pane gets into a running pane-ade, and what happens when it breaks.
A complete worked example that replaces the built-in explorer is in
`docs/examples/user-panes/file-tree`; one that adds a new pane with its own stored data is in
`docs/examples/user-panes/todo`. Code: `packages/kernel/loader`, composed in `packages/apps/server/src/panes.ts`
and `packages/apps/client/src/panes.ts`. The decisions behind it are in
[placement.md](./placement.md).

## What a user pane is

A folder in the config directory (`~/.config/pane-ade/user-panes/<id>/`) with the same
three ports a built-in has:

```text
package.json           "pane-ade": { "id", "slot"?, "contract" ("major.minor"), "css"?, "themes"?, "provides"?, "requires"?, "capabilities"? } plus the pane's own npm deps
src/shared/index.ts    export const manifest: PaneManifest   (loaded in the kernel process)
src/server/index.ts    export default defineServerPane(...)  (runs in a child process)
src/client/index.tsx   export default ClientManifest            (bundled for the browser)
pane-ade.json          the pane's own config, optional; checked by the `config` schema the shared entry exports
pane-ade.local.json    optional personal config over pane-ade.json (kept out of git); same merge rule as the main config
```

A pane styles its own slots with `css`: that file joins every theme, so the pane looks right whichever theme is active, including themes added later. It should read the theme's tokens with fallbacks (`var(--pane-ade-space, 4px)`, `var(--pane-ade-color-fg-muted, currentColor)`, `var(--pane-ade-mono-font, monospace)`) so it follows each theme's rhythm and colours. `themes` is for the rest: a name that matches a configured theme adds css for that theme only, and any other name is a new theme the pane ships.

The pane's config lives in its own `pane-ade.json`, not in the main config: the loader reads it,
merges `pane-ade.local.json` over it when that file exists (objects key by key, arrays and scalars replace),
checks the result against the shared entry's `config` schema, and gives the child the result. An edit to the
file reaches the running pane with `userPane.reload`, without a restart of pane-ade. A file the schema rejects keeps the last good config
and logs the problem; a file that is not JSON skips the pane at load, the way any other load failure does.

Only `shared` is required. `pane-ade new <id> [--slot <built-in>]` writes a working
one. The `pane-ade` skill (`.agents/skills/pane-ade/`) is the contract as an agent
should read it.

### Pane traits

A pane definition may declare `traits` so stacks and the dock treat the pane
type properly without the layout naming it:

- `headerless: true`: the pane shows no header of its own (a bar, say).
- `fixedSize: "fit"`: the pane is sized to its content. In a dock side that
  means no resize handle and no collapse.
- `closable: false`: the pane has no close button and the server refuses to
  close it; only resetting the dock removes it.
- `narrow: true`: the pane works on a narrow screen (a phone, about 360px
  wide). The mobile view shows a pane without it behind a best-on-desktop
  notice, so declare it only once the pane has been tried at that width.

```ts
const ruler = emptyPaneDefinition("ruler", {
  traits: { headerless: true, fixedSize: "fit", closable: false },
});
```

A pane can be docked from `layout.dock` (`{ "side": "left", "panes": ["ruler"] }`)
and then follows the active workspace instead of belonging to one. A side's panes are tabs of one stack;
set `"split": "vertical"` (or `"horizontal"`) to give each its own stack in a split. In a split side a
pane may be a nested group: `{ "split": "horizontal", "panes": [...] }` for a split, or
`{ "tabs": [...] }` for a stack of tabs, to any depth up to 12.

### Bar entries

A command may publish a `bar` placement so the default bar shows it:

```ts
{
  id: "notes.open",
  title: "Open notes",
  group: "notes",
  bar: { side: "right", order: 20, icon: "notebook" },
}
```

`side` is `left`, `center` or `right`; `order` sorts within the side; `label`
and `icon` override the title and add a glyph. `menu: "new-pane"` puts the
command in a menu the bar owns instead of a button. The bar composes these from
the runtime command registry, so removing the pane removes its button, and a
command without a placement stays in the palette only. There is no generated
union of bar ids: the runtime registry is the source of truth. A user's bar
config names commands directly and replaces the defaults for any region it
gives.

A pane may also draw a component in the bar, such as a row of status dots:

```tsx
barWidgets: { clock: { side: "center", order: 10, Widget: Clock } },
```

The default bar places it at `side` and `order` among the command buttons. A bar
config names it as `{ "widget": "notes.clock" }` (`<pane id>.<key>`); a name no
loaded pane contributes renders nothing.

## Parts

Read a part only when its trigger applies.

| Part                                                                           | Read when                                                          |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| [Working on a pane](./loader/working-on-a-pane.md)                             | you author or debug a user pane                                    |
| [Boot, process model and services](./loader/runtime.md)                        | you change how a pane boots, runs as a process, or calls a service |
| [Client sharing, errors, reload and recovery](./loader/client-and-recovery.md) | you change what a client pane may use, reload, or recovery         |
