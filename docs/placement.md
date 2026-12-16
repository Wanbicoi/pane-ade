# Where does it go?

Status: draft, 2026-11-13. Purpose: end placement debates in 30 seconds.
If a case cannot be decided with these rules, the rules are wrong. Fix the
rules here, then move on.

## Layout

```text
packages/kernel/*    mechanisms and capabilities, no product nouns
packages/panes/*  shared + server + client ports, owns its own domain logic
packages/sdk         contract types the kernel exposes and panes consume
packages/apps/*      composition: server, client and cli boot, registries and glue
```

`packages/kernel/shell` (`@pane-ade/shell`) is the shell chrome: the dock layout, the
bar, the workspaces pane, the search pane and the doctor pane. They project kernel
state or host what panes contribute, so they are kernel and not replaceable panes. The doctor reads only kernel facts (version,
config status, themes, database, the loader's panes and log) and names no pane, and it
must show a broken install, so it cannot depend on a pane that failed to load.

`packages/apps/composition` is the composition root: generated registries,
config sections, migrations and the kernel catalog. It is the one package
allowed to name concrete panes.

Dropped from the old repo on purpose: `domains/`, `wiring/`, and the split of
`core` / `protocol` / `db` into separate top-level packages. Domain logic lives
in its pane. Registration is generated from the `packages/panes/` folder.
Kernel internals may be folders, not packages.

## Rules (apply in order, stop at the first that matches)

1. **Owned by a user-visible capability?** (a pane, command)
   It goes in that pane, even if other things use it later.
2. **Flow spanning panes?** It lives in the pane where the user starts it
   (the owner of the trigger). That pane reaches others only through a
   kernel contract (registry, event, capability) or another pane's
   published contract.
3. **Needed by two or more panes?** Do not decide up front. Keep it in the
   first pane. When the second consumer arrives, either promote it to a
   kernel capability (rule 4) or publish it as that pane's contract.
4. **A mechanism with no product noun?** (transport, persistence, layout,
   registries, config engine, workspace-scoped fs/exec) Kernel. The stack and
   dock mechanism (`DockService`, stack nodes, pane traits) is kernel layout.
   The bar is a shell pane type (`packages/kernel/shell/src/bar`): the dock decides
   which side it sits on, and it is alone there. Its entries are command buttons
   and command menus composed from the `bar` placement a command publishes, so it
   names no pane. When no dock side shows a bar, the shell draws the same bar as
   its fallback.
5. **Still unsure?** Put it in the pane and move on. A wrong placement is a
   cheap move later. Hesitation is the expensive part.

## Shell or pane?

A feature is shell chrome (`packages/kernel/shell`) when any of these holds:

1. **It projects kernel state only** and names no pane (workspaces pane, doctor).
2. **It must work when panes fail or are absent**, as a recovery path (doctor, the
   fallback bar, `layout.reset`).
3. **It hosts an extension point many panes contribute to**, and renders what they
   give (search pane and search providers, pane header and `paneStatus`, the bar and
   `CommandMeta.bar`, the selection toolbar and `CommandMeta.selection`).
4. **It needs `@pane-ade/ui/host`**, the half of the runtime closed to panes (dock
   state, mobile shell, notification stack).
5. **It frames every pane and must behave the same for each** (dock, stacks,
   maximize).
6. **No one would replace its policy**, only restyle it, which CSS hooks cover.

Anything else is a pane: it owns a product noun, a policy worth swapping, and the
app runs without it. A pane may still read an extension point for its own job (the
terminal's pane list reads `paneStatus`); the shell is the one host every
contributor targets.

## Dependency rules

- Kernel imports nothing from panes.
- A pane imports the kernel only through `sdk/` and, on the client, `@pane-ade/ui`:
  the two halves of one contract (`sdk/client` types the pane hands the host,
  `@pane-ade/ui` the running host it calls). `@pane-ade/ui/host` is the shell's half
  and is closed to panes.
- A pane imports another pane only through that pane's contract, as
  `@pane-ade/contracts/<id>`, and the dependency is declared in its manifest
  (`requires`; there is no optional form). No deep imports. No cycles.
- Prefer a kernel extension point when many panes contribute to one thing
  (search providers). Prefer a declared contract dependency when one pane
  builds on one other (agents on terminal).
- A client that names another pane by string (a command, a view, a pane type) lists
  its id in `ClientManifest.requires`; there is no optional form, because a pane that
  loads but cannot do its job is worse than one that is absent. the `requires` gate step fails an
  undeclared command; a published constant (`DIFF_VIEW`, `TERMINAL_PANE_TYPE`) makes the
  name an import. Server manifests do the same with service keys.
- Test of replaceability: any built-in pane must be removable and
  replaceable by a user pane without editing another pane.
- Test of ejectability: a built-in pane must compile using only `sdk/`,
  `@pane-ade/ui` and the published contracts of its declared dependencies.
- Replacement is by contract: a user pane that serves a built-in's contract id
  and passes its conformance suite (`pane-ade check-contract`) replaces it, dependents
  included. Git, the explorer watcher, agents and terminal publish a
  contract with a suite.

## Stalled cases, resolved

| Case                                       | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Rule |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Agents and terminal                        | `packages/panes/agents` owns agent state and its panes. `packages/panes/terminal` publishes a contract (sessions, output, exit, OSC reports). Terminal does not know agents exist: the agents process subscribes to those events through the service channel, and one provider's events keep their emit order.                                                                                                                                                                                                                                                                                                                                                    | 2    |
| Git diff pane                              | `packages/panes/git` owns it, including its read-only rendering. Editor does not own git. Reusing editor components is a published editor contract if it is ever needed, otherwise duplicate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 1, 3 |
| Search providers                           | Kernel owns the provider registry and `workbench.pick`. Each pane registers its own providers. File and text search is a kernel capability (`packages/kernel/search`: the index, ripgrep and the tRPC procedures `search.files` and `search.text`, run as a supervised child process the composition root always loads); its `file` and `text` providers, the search pane and the command, workspace and pane providers are shell chrome in `packages/kernel/shell/src/search`, so search is not a replaceable pane. `search.openPlacement` in config says where a result opens. A pane that asks the user for a file calls `openPickedFile` from `@pane-ade/ui`. | 1, 4 |
| First-run layout                           | Kernel creates a workspace and an empty layout. Panes contribute default-layout entries (pane type, order). Config can override. Kernel names no concrete pane.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 4    |
| Files outside a workspace                  | A workspace is a root for relative paths, config, cwd, git and tasks, not a boundary for files. The file routes serve any path the server can reach (the server already trusts any local caller). `resolve` starts a relative path at the root and lets an absolute path or `..` leave it.                                                                                                                                                                                                                                                                                                                                                                        | 4    |
| File openers (image, video, markdown, url) | Kernel opener registry. Media, editor, and web register claims. A viewer claims the files it shows by `match` (images, video, markdown, html) so a plain open lands in it; the editor takes the rest and the `editor` view reaches it on purpose.                                                                                                                                                                                                                                                                                                                                                                                                                 | 4    |
| Links (`path:line:col`, URLs)              | A `links` pattern finds text in a pane and names a command; the command names the target kind. A terminal's OSC 8 hyperlink resolves through the same patterns, so no pane carries its own opener. A URL opens as `{kind: "url"}`, which the kernel gates with `parseExternalUrl` (http(s) only). A path opens as `{kind: "file"}`, which the kernel resolves against the asking pane's file and the workspace roots. The editor parses its own `path:line:col` text, so the kernel has no link kind.                                                                                                                                                             | 1, 4 |
| Workspace                                  | Kernel, minimal: id, roots, active flag, change notification. Anything that interprets a root is a pane.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 4    |
| Config sections and keymap                 | Kernel engine. Panes contribute section parsers and default bindings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 4    |
| Markdown preview                           | Own pane type in the editor pane. Its renderer is the shared `Markdown` in `@pane-ade/ui`, because the agent chat renders markdown too.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 1, 3 |
| Workspaces list pane                       | Shell, because it is a projection of kernel state.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 4    |
| Bar default entries                        | The bar composes its default entries at render time from the command registry. A command publishes `bar: { side, order, label, icon, menu }` in its own manifest; the bar owns the menus and the regions. Removing a pane removes its button without editing the bar. A user config still names commands directly and replaces a region it gives.                                                                                                                                                                                                                                                                                                                 | 1, 4 |
| The bar itself                             | Shell chrome by Shell or pane 2, 3 and 6; where it lives and how the dock holds it is rule 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 4    |
| `pane-ade ctl` and what it can reach       | `pane-ade ctl` is a generic caller in `apps/cli`: `procedures` lists, `call` runs, and it holds no verb for any pane, layout or terminal. A new capability is a procedure in the router of the pane or kernel fragment that owns it, and `ctl` reaches it with no edit. The `catalog.*` procedures (panes, commands, panes, the procedure list) are in the composition router, the one place that names every pane.                                                                                                                                                                                                                                               | 2, 4 |

## Kernel capability surface (first draft)

What panes, built-in or user-written, may rely on. Anything a built-in
needs outside this list is a missing capability: add it here, do not reach
around.

- layout actions (create, split, float, maximize, focus)
- workspace read and change events
- fs (relative paths start at the workspace root; no path is refused)
- exec and pty
- push publish and subscribe (pane-owned messages)
- per-pane storage (kv or sqlite file; no migrations on the main DB)
- config section registration
- registries: pane types, commands, openers, search providers, routes, default-layout entries, keymap scopes

## Decisions (grilled and confirmed 2026-11-13)

- **Repo:** orphan branch `next`. Replaces `main` after parity; the old line is
  tagged `legacy`. Clean break: no import of old config or DB.
- **Stack:** unchanged (Bun, React, tRPC, WebSocket push, xterm, CodeMirror).
- **Enforcement:** a boundary lint in `bun run verify` from day one
  (kernel imports no pane, no deep imports, declared and acyclic pane
  dependencies).
- **Git access:** `packages/panes/git` publishes a small contract. Explorer and
  editor depend on it optionally and degrade gracefully. Git diff rendering
  lives in `packages/panes/git`. The workspaces list pane lives in the shell.
- **Replacement:** config names the provider for each slot; the built-in is the
  fallback. `pane-ade ref source <dir>` writes the program's source, built-ins
  included, as reading material.
- **User server code:** one child process per user pane, JSON-RPC 2.0 over
  stdio. Built-ins run in-process.
- **User client code:** bundled by the host with React, `@pane-ade/ui` and the SDK
  as host-provided externals (import map). Each pane has its own
  `package.json` and may bring its own npm dependencies. Built-in panes are
  workspace packages with their own `package.json` so they stay ejectable.
- **Format:** source folders (TypeScript, manifest, package.json) built by the
  host at load. A contract mismatch refuses to load with a clear error; the
  built-in fallback runs.
- **Data:** one SQLite file per pane, opened with its migrations through
  `ctx.openDatabase`. No migrations on the main DB; `ctx.openSystemDatabase`
  gives a read-only view of it.
- **CSS:** stable `data-pane-ade-*` attributes plus CSS variables. Internal class
  names are not API.
- **Editing agent:** external agent in a terminal pane. pane-ade ships the
  `pane-ade` skill, SDK types, `pane-ade ref` (source, theme hooks, themes), and a diagnostics log file. No
  built-in agent.
- **Reload:** `userPane.reload` rebuilds client code and restarts the pane's
  child process. A crash restarts with backoff; repeated failure falls back to
  the built-in.
- **Recovery:** the config folder is a git repo, plus a safe mode that starts
  with user panes and CSS disabled.
- **Trust:** capabilities are declared in the manifest and disclosed at
  install (source preview, agent-written summary). Not enforced. A child
  process is crash isolation, not security.
- **Milestones:** (1) replaceability proof: kernel, terminal, explorer, and a
  user-written explorer loaded from the config folder; (2) port everything on
  `main`; (3) marketplace as a git repo index, install by clone.
- **Docs tooling:** `@unit` / `docs:behavior` / `cdoc` carried over and
  adopted gradually.
- **Naming:** "pane" is the unit (the term on `main`). Earlier
  restructure experiments are discarded and do not constrain `next`.

## Status (2026-11-13)

Done: the taxonomy and boundary lint; the runtime loader, slots, safe mode,
the log file, hot reload; `pane-ade new/ref/user-panes`; the generated
`data-pane-ade-slot` reference; the git-index marketplace; a worked explorer
replacement verified in a browser; git extracted as a pane with a published
contract; the lint exception list for panes reaching kernel packages is empty.

Where this deviates from the decisions above:

- **`ref source`** writes a built-in's source (with the rest of the program) as reading
  material. Built-ins run in-process on tRPC and use services the child process
  protocol does not offer, so their source does not load as a user pane
  unchanged. `pane-ade new --slot` is the working path.
- **CSS hooks**: the stable contract is `data-pane-ade-slot` plus the `--pane-ade-*`
  variables. State attributes (`data-state`, `data-variant`, ...) keep their
  unprefixed names; some come from libraries.
- **First-run layout** stays in the composition root (`packages/apps/composition`), which is
  the one place allowed to name panes. A contribution mechanism would add an
  extension point with one user.
- **Search providers** for kernel entities (commands, workspaces, panes, files)
  stay in the shell search (`packages/kernel/shell/src/search`), which reads every
  contributed provider from the client runtime. Before this, the pane ignored providers other panes
  contributed, so the extension point only worked for search's own.
- **The git diff pane** is in the git pane, with its own small read-only
  code view (a few lines of theme and language lookup repeated rather than
  imported from the editor). A file open that asks for the `diff` view is claimed by
  the diff opener of the git pane, so the explorer asks for a diff without naming it, and the
  editor no longer has a server port at all.
- **Agents** are a pane (`packages/panes/agents`): its own record view,
  table and migration, `agents.list` procedure, `agents.changed` push, pane,
  counts pane and search provider. Two things stayed on purpose. The agent
  reporting vocabulary (`AgentState`, `AgentKind`, `OscReport`) is the
  terminal's published contract (the zod schema is the source of truth), and
  agents imports it from `@pane-ade/contracts/terminal` (rule 3). The terminal-to-agents bridge lives in `apps/server/src/agent-signals.ts`,
  the composition root, so neither pane imports the other.
  To let agents leave the kernel store, a generic **pane-status** extension point
  was added: a pane contributes a hook reporting a status for a pane, and the
  shell's pane header and terminal's pane list read it through `usePaneStatus`
  without naming agents. The snapshot and push protocol no longer carry agents.
- **`kernel/db` generated schema** still names `terminal_sessions`, because it is
  generated from the migrations.
- **`packages/wiring/*`** is gone: it became `packages/apps/composition` (`@pane-ade/composition`, with `./server` and `./client` entries).

## Still open

- Whether user panes need a way to contribute a process-side pane runtime
  (the terminal's hook).
- Per-capability enforcement. Today capabilities are declared and disclosed only.

## Revising this doc

If a placement question comes up twice, add a row to the table. If it comes up
three times, change a rule.
