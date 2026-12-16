# Client sharing, errors, reload and recovery

Part of [Pane loader](../loader.md). Read when you change what a client pane may use, reload, or recovery.

## Client sharing

The bundler compiles JSX for production, so a bundle calls `react/jsx-runtime` and never
`jsxDEV` (React's production build leaves that undefined). It leaves `react`,
`react/jsx-runtime`, `react-dom`, `react-dom/client`, `@pane-ade/ui`, `@pane-ade/sdk` and `@pane-ade/sdk/client` as
bare imports. `apps/client/index.html` carries an import map pointing each at
`/api/user-panes/_host/<name>.js`, a stub the server generates from the pane's
export names, which re-exports `globalThis.__ADE_HOST__[name]`. The shell fills
that registry before importing any pane. A test checks the import map in
`index.html` against `HOST_MODULES`.

### What a client pane may use

The shell owns one client runtime (store, push table, socket, tRPC client) and
hands it to the React tree with `ClientProvider`. A pane never imports a
store, socket or tRPC singleton; `@pane-ade/ui` exports no such object.

- **Read shell state:** `useClientState((state) => …)` in a component, or
  `clientState()` in an event handler or command handler. `subscribeClient(fn)`
  is the subscription form (return value unsubscribes).
- **Pane registry:** `useClient()` returns the composed runtime — commands,
  pane metadata, registered openers, search providers. Pass it down to plain
  functions instead of reading it from a module.
- **Show a thing:** `workbench.open({ target, from?, placement?, focus?, duplicate?, inline?, view? })`.
  A `target` is a `file` (absolute or relative path, `line`, `col`), a `url` (the kernel
  accepts http(s) only), or a pane type. A pane that gets raw `path:line:col` text
  parses it itself, as the editor does for `editor.openLink`. The kernel reveals a
  pane that already shows the target, else retargets a replaceable pane (`placement:
  "replace"`, the default), else places a new one as a `tab`, `split` or `float`. A pane
  type that sets `singleton` is revealed instead of created twice. Failures are reported
  unless `inline: true`; the call resolves to `{ ok: true, paneId }` or
  `{ ok: false, message }`. `workbench.focusPane(id)` reveals a pane you already have and
  `workbench.runCommand(id, args)` runs a command.
- **Name another pane:** a client that runs another pane's command, shows its view
  or opens its pane type by string lists that pane's id in `ClientManifest.requires`.
  When an id is missing the pane is not loaded: a warning toast and the diagnostics log
  name it, and so is every pane that requires it. A user pane that takes a built-in's
  slot satisfies the id of that slot. There is no optional form: a pane that loads but
  cannot do its job is worse than one that is absent.
- **Claim what to show:** `ctx.registerOpener({ kinds, view?, match?, open })` in
  `activate`. `open(target, request)` returns `{ type, config, isSame?, canReplace? }`: the
  pane you want, how to recognize one that already shows it, and whether a pane may be
  retargeted. You never place, focus or report; the kernel does. A `view` (such as
  `diff`) lets one file be shown in more than one way. The latest registered opener whose
  `match` accepts the target wins.
- **Choose a result:** `workbench.pick({ kind, options? })` asks the user to choose one result
  of a kind and resolves to the row (read its `value`) or `null`. You name the kind, never the
  pane that provides it or the one that shows the choice. A pane that contributes results
  declares a `searchProviders` entry with that `kind`: `search` returns rows from state the
  client holds, `fetch` (debounced, aborted when the query changes) returns rows that need a
  request, and a `prefix` such as `@` lets the user limit the search to it. With no
  picker, or no provider of the kind, the user gets a warning and the caller gets `null`.
- **Choose several results in a row:** `workbench.pickSession(async (pick) => …)` keeps one
  picker open while `run` asks more than once, so a later choice can depend on an earlier
  answer. `pick` is `workbench.pick` inside the session: it resolves to the row or `null`.
  The picker closes when `run` returns or throws (a throw is reported and the session
  resolves `null`), so a chain that stops early leaves nothing open. When the user gives up
  (Esc, or focus moves elsewhere) that pick resolves `null`, the session is over, and every
  pick after it resolves `null` at once, so check each answer. `workbench.pick` is a session
  of one.

  ```ts
  const added = await workbench.pickSession(async (pick) => {
    const host = await pick({ kind: "host" });
    if (!host) return null; // gave up
    const folder = await pick({ kind: "folder", options: { host: host.value } });
    if (!folder) return null;
    const name = await pick({ kind: "name", options: { default: String(folder.value) } });
    return name ? { host: host.value, folder: folder.value, name: name.value } : null;
  });
  ```

  A pane that shows the choice calls `ctx.registerPicker(open)`, where `open()` returns a
  `PickSession`: `pick(request)` shows the choice and resolves the row or `null`, and
  `end()` closes the picker (ending twice does nothing). The latest registered wins. The
  picker shows nothing until the first `pick`.
- **Pushes:** `ctx.onPush(method, schema, handler)` in `activate`, or
  `useClient().client.push` inside a component. Both are scoped to the shell's
  one socket; the runtime hands the same frames to every subscriber.
- **Your own state:** a zustand store inside your pane's `src/client`, not the
  shell store. The shell store's actions (snapshot, config, layout) are not part
  of the published surface.

## Errors and notifications

A user-visible failure uses `reportError` from `@pane-ade/ui`; the one-reporter rule,
severity levels, and toast behavior are in [errors.md](../errors.md). A bundle
that fails to load also calls `reportPaneError`, so the detail lands in
`<config>/diagnostics.log`.

## Reload

The server watches each loaded pane's folder (ignoring `node_modules/`,
`data/`, `.git/` and `*.log`). After a 300 ms quiet period it rebuilds the client
bundle, restarts the child process, and pushes `panes.changed`, which makes
the shell reload. A failed rebuild or restart is recorded in the log and the
next good edit recovers it. The restart resets the crash history, so a pane
that was marked failed by a crash loop comes back once its code is fixed.

A theme css file the pane declares in `themes` is the exception: it triggers none
of this. The shell swaps the stylesheet in place, as it does for a configured theme
file, so a style edit keeps the page and the pane's process as they are. The client
must not import that file: it is served as a theme, not bundled, and an import would
leave the bundle stale after an edit.

## Recovery

- Everything that goes wrong is a JSON line in `<config>/diagnostics.log` (read it
  with `tail` or `jq`). Browser-side failures are posted to
  `POST /api/user-panes/<id>/report` and land in the same file.
- `pane-ade --safe` starts with no user panes.
- `pane-ade new` makes the config folder a git repo (with a `.gitignore` for
  `node_modules`, `data/` and the log), so `git revert` is the way back.

## Known limits

- Edits to a pane's server or client files reload live (a file watcher
  restarts the child process, rebuilds the bundle, and the shell reloads).
  Changes to the shared manifest or `package.json` need an pane-ade restart, and say
  so in the log. Set `PANE_ADE_NO_WATCH=1` to turn watching off.
- `pane-ade ctl call userPane.reload '{"id":"<pane id>"}'` runs the same reload on demand, with
  or without the watcher: it rebuilds the client, restarts the server, reloads open browsers and
  returns the problems it logged. It does not apply a shared or `package.json` change either.
- A theme file is watched by path, so replacing a directory symlink above it while
  pane-ade runs silences it until the next restart. Edits through a symlinked
  folder, and atomic saves, are fine.
- A built-in cannot be copied wholesale and run as a user pane. Its service
  already runs behind this host, but its router, publishers and pane runtimes are
  adapters in the kernel process. `pane-ade ref source <dir>` writes the source
  as reading material instead.
- A user pane replaces a built-in's service, not its tRPC router: the browser
  keeps calling the built-in's procedures, which call whichever provider is loaded.
  A replacement that needs different procedures also adds its own client and
  methods.
- Events emitted before a subscriber attached are lost. After a provider restart
  the subscriber gets a resync, not the missed events.
- A user pane that fails its `requires` stays running until shutdown; it is
  only kept out of the routers.
- If a user client bundle fails in the browser after the server installed it, the
  built-in's client view stays while its server procedures are gone, so that pane
  shows errors until the pane is fixed. `diagnostics.log` says why.
- User panes have no `paneRuntimes` (the terminal's process-side hook) yet.
