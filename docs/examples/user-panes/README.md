# Example user panes

Sample user panes. Each folder is a complete pane package: copy it into the `user-panes/`
folder of your config directory and restart pane-ade. See [loader.md](../../loader.md) for how a
user pane loads.

| Folder         | What it shows                                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file-tree`    | A complete replacement for the built-in explorer: its own server, watcher and React pane (see its README).                                                                                        |
| `todo`         | A new pane type with no slot: a todo list with create, read, update and delete, kept in the pane's data dir.                                                                                      |
| `agent-kanban` | A board of the agents the `agents` pane lists, plus items the user adds by hand. The user drags cards between columns; an agent's state never moves a card. An ended agent card reopens its pane. |
| `tasks`        | The tasks pane: lists what the workspace can run (`tasks.sources`, npm scripts, make, cargo) and runs each task in a terminal pane. It was the built-in tasks pane, moved out.                    |
| `jira`         | A Jira Cloud viewer with two panes: a list (raw JQL and searchable saved queries) and a detail per issue (see its README).                                                                        |
| `inbox`        | Markdown entries with tags in a SQLite table and a read-only tags report: two pane types in one package, a formatting toolbar, search, archive and an undoable delete.                            |
| `scheduled`    | A read-only cron-job and run-history viewer; agents manage jobs through ctl (see its README).                                                                                                     |

## todo

```sh
cp -r docs/examples/user-panes/todo ~/.config/pane-ade/user-panes/
```

Restart pane-ade, then run "New todo pane" from the command palette, or "Add a todo" to type one
straight into the list.

- **shared** (`src/shared/index.ts`): the `todo` pane type (a singleton), two commands (`pane.newTodo`
  reveals the pane, `todo.add` asks for a title), the `Todo` type (`completedAt` is the finish date, null while to do).
- **server** (`src/server/index.ts`): `list`, `create`, `update` (`done` stamps or clears the completed date),
  `move` (reorder), `remove`. The list is one JSON file in `ctx.dataDir`; every write publishes `todo.changed`.
- **client** (`src/client/index.tsx`): the pane calls the server with `callPane` and refetches on the
  `todo.changed` push, so two todo panes stay in step. The list is two groups, To do and Done; a done
  row shows its completed date. Drag a row to reorder it within its group, or press Alt+Up / Alt+Down on
  its title. Click a title to edit it; Enter saves, Escape cancels.

### Styling

Every pane names its stylesheet as `css` in `package.json`, and the shell adds it to every
theme, so the pane is styled under TUI, minimal or any theme added later. The Add and delete buttons are `Button`, the delete glyph is `Icon`, the text inputs are `Input` and the done
box is `Checkbox`, all from `@pane-ade/ui`, so the theme draws them like every other button,
icon, input and checkbox. The rows are `ListItem` in a `List`, so the theme draws them like the
agents and workspaces rows. The pane's own hooks are `data-pane-ade-slot` values: `todo`, `todo-form`,
`todo-groups`, `todo-group`, `todo-group-title`, `todo-title`, `todo-date`, `todo-empty`,
`todo-loading`, plus the shared `list` (`data-drop="end"` while a drop would land last) and
`list-item` (with `data-done`, `data-dragging` and `data-drop="before"`);
todo.css (./docs/examples/user-panes/todo/todo.css) styles them with the theme's tokens (`--pane-ade-space`,
`--pane-ade-color-fg-muted`, `--pane-ade-color-hover`, …), each with a fallback, so it suits any
theme, light or dark.

## inbox

```sh
cp -r docs/examples/user-panes/inbox ~/.config/pane-ade/user-panes/
```

Restart pane-ade, then run "New inbox pane" (the entries) or "New inbox tags report" from the command
palette; "Inbox: capture an entry" opens the inbox with the cursor in the composer.

- **database** (`src/server/index.ts`): three tables in the pane's own SQLite file, made by migrations:
  `entry` (markdown `body`, `created_at` newest first, `archived_at`), `tag` (unique ignoring case) and
  `entry_tag` (the many-to-many link). A tag with no link rows is an empty tag.
- **server**: `listEntries`, `createEntry`, `updateEntry`, `archiveEntry`, `removeEntry` (returns the entry, so
  `restoreEntry` can undo it), `listTags`, `createTag` (finds an existing name instead of duplicating it)
  and the read-only `tagReport`. Every write publishes `inbox.changed`.
- **client** (`src/client`): two views, `inbox` (search, tag filter, archived toggle, entries, a composer at the
  bottom) and `inbox-tags` (a count per tag; a click expands its entries, which can be edited there). The editor
  is a `Textarea` with a toolbar and shortcuts (`markdown-format.ts` holds the pure text edits, with tests); the tag
  picker is the filter menu with a "Create" row (`TagPicker.tsx`).
- **tests**: `src/server/index.test.ts` runs the real methods on a real SQLite file.

## tasks

```sh
cp -r docs/examples/user-panes/tasks ~/.config/pane-ade/user-panes/
(cd ~/.config/pane-ade/user-panes/tasks && pane-ade bun install)
```

The `pane-ade bun install` is needed once, for `zod` (the config schema); the pane has no other npm
dependency. Restart pane-ade, then run "New tasks pane" from the command palette, or "Run a task".

- **shared** (`src/shared/index.ts`): the `tasks` pane (not a singleton, so several can run side by side),
  two commands (`pane.newTasks`, `tasks.run`), and its config (`config.ts`: `sources`, `afterRun`,
  `placement`), read from the pane's own `pane-ade.json` when it has one; with none, the defaults apply.
  `methods.ts` holds the zod schema of each server method.
- **server** (`src/server/index.ts`): `list` (what each source can run, on the workspace's host), `command` (the
  shell command of one task and its directory), `sessions` (the terminal session of each pane) and `restart`
  (a finished run's terminal, restarted through the kernel). It publishes `tasks.changed` when a terminal starts or
  exits, so the list reloads. It requires the `terminal` and `kernel` services, declared in `package.json`.
- **client** (`src/client/index.tsx`): the runs list. A run is a terminal pane tagged with its task; the client joins
  the task panes with their sessions (`runs.ts`). Running a task opens the terminal (`pane.create`, or a tab of the
  newest run), or, for a finished run, updates its config and restarts it. A running task is focused, not started again.
- **styling**: tasks.css (./docs/examples/user-panes/tasks/tasks.css) styles the `data-pane-ade-slot` hooks `tasks-pane`, `tasks-toolbar`, `tasks-state-dot`,
  `tasks-name`, `tasks-source`, `tasks-status`, `tasks-error`, `tasks-loading` and `tasks-empty` with the theme's tokens and fallbacks.
