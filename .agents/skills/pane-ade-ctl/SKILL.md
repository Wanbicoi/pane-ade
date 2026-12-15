---

name: pane-ade-ctl
description: Operate a running pane-ade through `pane-ade ctl`, the same procedures the browser uses. Use when `PANE_ADE=1` is set (you run in a pane-ade terminal or agent chat), or when asked to read state, arrange panes and layout, or read and type into terminals.
allowed-tools: Bash(pane-ade ctl:*)
---

# Drive pane-ade

## Where you are

Terminals and agent chats started by pane-ade carry their coordinates:

| Variable                         | Value                                   |
| -------------------------------- | --------------------------------------- |
| `PANE_ADE=1`                     | you run inside pane-ade                 |
| `PANE_ADE_PANE_ID`               | the pane your shell or chat occupies    |
| `PANE_ADE_HOST`, `PANE_ADE_PORT` | the server; `ctl` targets it by default |

`pane-ade ctl call pane.list` shows your pane among the others. `ctl` needs no
flags in a pane-ade terminal or agent chat. Outside one:

1. Start pane-ade (`pane-ade`, or `bun run dev` in the repo, which prints the URL).
2. Target it with `--port <n>` or `--url <http://host:port>`; the default is `127.0.0.1:4780`.

## Loop

1. `pane-ade ctl call catalog.get` once. Done when you have the pane types with their config schema, the commands, and the pane packages with load errors.
2. `pane-ade ctl procedures <namespace>` for the input of what you want.
3. `pane-ade ctl call <path> '<json>'`.
4. Read back with `pane.list`, `surface.get` or `terminal.start`. Done when the read-back shows the change you asked for.

`pane-ade ctl help` lists the commands.

## Troubleshoot

`pane-ade ctl call doctor.report` answers "what is wrong with this install" in one
read: the version, build and unreleased changes, the server's host, port and config
folder, whether the last config edit took effect (`config.error`), each theme and
whether its file exists, the database path and size, every pane (built-in and user)
with its load errors, and where the log file is. Call it before reading
`diagnostics.log` or guessing at a config problem. It reports paths and states, never
config contents. The doctor pane shows the same report to the user.

`diagnostics.log` in the config folder is the log of the server and every pane: one JSON
object per line with `time`, `level`, `ns` (the subsystem, or a pane's id) and `message`, plus
fields such as `paneId`. Filter it with `jq 'select(.paneId=="p_1")'`, or read the last lines
with `tail -n 20`. To trace a subsystem, set `logging.namespaces`
(for example `{ "agents": "debug" }`) in the config, reproduce, and read the file.

## Guardrail

`terminal.input` runs what you type with the user's permissions, and the server
accepts any local caller, so every procedure (`workspace.remove` and
`terminal.kill` included) is one call away. Send what the user asked for, and
leave your own pane (`PANE_ADE_PANE_ID`) running: closing or killing it ends you.

## Gotchas

- `pane.move` rearranges a pane and keeps its state; closing and reopening loses it. Its zones:
  `nest` joins two panes side by side as one layout tab, and `in-center` makes them inner tabs
  of one layout tab when the target's stack has another tab (otherwise an outer tab).
- A floating window is a surface (`surface.get` with an id that starts `f_`) holding tabs and
  splits like a workspace; `pane.list` shows each pane's `surfaceId`. `pane.moveToFloat
  '{"paneId":"<id>"}'` puts a pane (or `layoutTabId`, its whole layout tab) in a new window, and
  `pane.move` and `pane.moveToWorkspace` take it out again. `float.setGeometry
  '{"surfaceId":"<f_id>","dx":0,"dy":0,"width":560,"height":360}'` places a window (`dx` and `dy`
  are the offset of its center from the viewport's center, in px; the server clamps) and returns the
  stored one, `float.raise` puts it on top. A window is deleted when its last pane closes or leaves.
  `layout.reset '{"workspaceId":"<f_id>"}'` deletes a window whose stored tree cannot be read,
  with its panes; `float.closeAll` closes every window's panes and deletes all such windows.
  `pane.create` with `"floating": true` opens a new window and refuses a `surfaceId`.
- `pane.create`, `pane.addTab` and `pane.move` make the new or moved pane the
  active tab of its stack, which switches what the user sees. Pass `"activate": false` to
  stay silent: the stack keeps its tab, and a `pane.create` joins the stack the layout shows
  first as a tab instead of opening a new stack. A tab beside a chosen pane is
  `pane.addTab` with that pane's id, `type` and `config`; it opens in that pane's workspace. `pane.split` accepts the
  flag and ignores it, since a split is a new stack. Nothing in `ctl` moves the user's
  keyboard focus.
- `workspace.remove` takes `{"workspaceId": "<id>"}`; check a mutation's input with
  `ctl procedures <path>` before sending a guess.
- A pane from `pane.create` has no PTY until `terminal.start`, which returns the
  scrollback as raw terminal output, escape codes included. Poll it to read more:
  output does not stream through `ctl`.
- `terminal.input '{"paneId":"<id>","data":"ls\r"}'`: Enter is `\r`, and JSON turns
  it into the key.
- A user pane has no procedures of its own; `userPane.invoke '{"paneId":"<id>","method":"<name>","params":{...}}'`
  runs one of its server methods and returns `{"result": ...}`. The pane id names an open pane,
  and the call goes to the user pane that owns its type, schema-checked like the browser's calls.
  It is a mutation and runs any method (a `create` writes), so call only the reads you want.
  The todo pane's tasks (its id is in `pane.list`): `userPane.invoke '{"paneId":"<todo pane id>","method":"list"}'`
  returns `{"result":[{"id","title","completedAt"}]}` in list order (`completedAt` is null while open).
- Command execution (the palette, shortcuts) is a browser feature with no procedure.
  For what the screen shows, use a browser check (the repo's `ui` skill).
