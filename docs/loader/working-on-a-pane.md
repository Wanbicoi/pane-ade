# Working on a pane

Part of [Pane loader](../loader.md). Read when you author or debug a user pane.

## Working on a pane

- **Running one.** `bun run dev` uses `docs/examples/` as its config folder, so it loads
  `docs/examples/user-panes/*`: `todo` loads, and `file-tree` loads only when the config selects it
  in `userPanes.slots`. To try a sample in your own config folder, copy it into `user-panes/` and
  restart (the sample's README has the command). A symlink to a pane folder works too, so a
  checkout can stay where it is; a link that does not resolve to a folder is ignored.
- **Calling the server.** `callPane(id, method, params?)` from the client reaches
  `methods[method]` in the pane's server entry. `params` is any JSON, or nothing, in which case
  the method receives `undefined`.
- **Declaring methods.** Export `methods` from `src/shared/methods.ts` (not the shared entry, which
  the browser bundles and which must not import the server entry of the SDK): one `{ params?, result? }` of zod
  schemas per server method, with `z` from `@pane-ade/sdk/server` (the host's zod, so the pane
  installs nothing). The host checks every call against it before it reaches the child: params
  that break the schema are a 400 naming each bad field, and a result that breaks it is a pane bug
  (logged, a generic 500). A method with no entry is not checked. The client types its calls with
  `paneClient<typeof methods>(id).call("method", params)` after `import type { methods }` from the
  shared folder, so a wrong method name or params fail `tsc`. The `todo` sample and the scaffold
  do this.
- **Typing a handler.** In the server, `method(schema, handler)` parses the params with `schema`
  and gives the handler their type; a mismatch is the same 400. Pass `methods.<name>.params` so the
  handler and the host check share one schema. `callPane` stays for a call with no declared schema.
- **Storing data.** `ctx.dataDir` is a private folder for the pane (`<config>/data/<id>`).
  `ctx.openDatabase(migrations)` opens the pane's own SQLite file (`<dataDir>/pane.db`) and runs
  its migrations: keys sort and name the steps (`0001_todos`), each runs once, and a step added
  later runs on the next start. The handle is a Kysely instance typed by the pane's own schema
  (install `kysely` in the pane folder for the types). The todo sample keeps its list there.
- **Reading system data.** `ctx.openSystemDatabase()` opens the main database (workspaces,
  panes, layout) read-only: every write is refused. The tables are the kernel's and may change
  with it, so type only the columns the pane reads. The two files are separate connections, so a
  query cannot join across them, and a pane never has migrations in the main database.
- **Dependencies.** The loader installs nothing. The client's `react`, `@pane-ade/ui` and
  `@pane-ade/sdk` come from the host through the import map. Any other npm package, and the
  type packages below, need `bun install` run in the pane folder.
- **Type-checking.** After `bun install` in the folder, run `bunx tsc -p .`. The scaffold's
  `package.json` declares `@types/bun` and `@types/react`, and its tsconfig pins `react` to that
  copy: `@pane-ade/ui` is host source that `tsc` compiles beside yours, and without the pin
  it resolves a second copy of React's types and the two collide. In this repo,
  `bun run verify --only examples` type-checks every sample pane.
- **Capabilities.** `"capabilities"` in the `pane-ade` block is an optional list of free-form
  labels (the file-tree sample uses `fs.read` and `fs.watch`). The marketplace's inspect step
  reports them, and nothing enforces them; no list of valid labels exists.
- **Themes.** `"themes"` in the `pane-ade` block is required, with at least one entry
  `{ "name", "css", "scheme" }`; discovery skips a pane without one. `css` is relative to the
  pane folder and `scheme` is `light` or `dark`.
- **Styling.** The shell links one theme file for the active scheme (the theme named by
  `defaultLight` or `defaultDark`, else the first theme of that scheme; at most 1MB). A pane
  theme whose `name` matches a theme in `ui.themes` (or an earlier pane's) extends it: its css
  is appended to that theme's, so the pane is styled whenever the theme is active. Name your
  theme like the one you style for, as `docs/examples/user-panes/todo` does with `rose-pine`
  and `rose-pine-dawn`, and keep the css to your own `data-pane-ade-slot` hooks. Any other name
  is a theme of its own, listed after the configured ones, so `theme.try` visits it and the
  defaults may name it; it must then paint the whole UI itself.
