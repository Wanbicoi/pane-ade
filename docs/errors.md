# Errors

How a failure reaches the user and the logs. This is the stable policy; the
notification design is recorded in
[plans/notification-toast.md](./plans/notification-toast.md), which is a past
decision, not current behavior.

## One reporter

Every failure has exactly one reporter: an inline pane state, an error boundary,
or a toast. A catch that reports must not also log; that double-counts the same
failure.

| Situation                            | Reporter                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| User action fails, no local surface  | `reportError(error, { source, severity?, key?, action? })` from `@pane-ade/ui` |
| Pane can show the failure            | Inline pane state; do not toast                                                |
| Render crash in a pane               | `ErrorBoundary`; inline fallback, no toast                                     |
| Render crash in the shell            | `ShellBoundary`; full-page fallback, no toast                                  |
| High-frequency push, malformed frame | Per-topic `console` log; no toast                                              |
| User-pane bundle fails to load       | `reportError` plus `reportPaneError` (the log)                                 |

`reportError` derives the summary and details with `errorMessage`, logs once,
and shows one toast. `notify(input)` is the lower-level API for a message that is
already user-facing and does not log. `trpcSend` reports automatically;
`trpcMutate`/`trpcQuery` stay explicit so a pane can render locally;
`trpcNotify` is silent by design.

## Toast behavior

- Errors are sticky; warnings last 6 s; info lasts 4 s.
- Timed toasts pause on hover, focus, and a hidden tab.
- A repeated key coalesces into one toast with a count; a dismissed key is
  suppressed for 1 s.
- The stack holds four items and evicts the oldest overall.
- The stack is global, bottom-right by default, and above the keymap overlay.
  Custom CSS may move it.
- Errors expose `role="alert"`; warnings and info expose `role="status"`. A
  details button appears when the cause chain adds something.

## Server

tRPC failures go through `onError`: an `PaneAdeError` logs at warn, an internal error
at error with a stack, and the procedure input is not logged. REST classifies a
thrown `PaneAdeError` as 400/warn and any other throw as 500/error. `WsHub` skips a
client whose send throws and closes it after three failures. A user pane's
load failure also lands in `<config>/diagnostics.log`; a pane render crash stays
in the pane boundary's inline fallback.

## The log

The server, the loader and every pane process write to one file,
`<config>/diagnostics.log`, one JSON object per line. The browser has no log file: its
`console` output is per tab, and a failure the user must act on is a toast.

```json
{
  "paneId": "p_4b31",
  "state": "blocked",
  "time": "…",
  "level": "debug",
  "ns": "agents",
  "message": "agents.report"
}
```

- `ns` is the subsystem: `server`, `trpc`, `http`, `layout`, `loader`, or the id of a pane
  package (`acp`, `agents`). It is what a level is set for.
- `message` is a sentence for a warning or error, and a short dotted name
  (`area.what-happened`) for a `debug` trace. The dotted name is the thing to search for.
- Every other key is a field: flat ids and states (`paneId`, `workspaceId`, `state`). Never a
  message body or command text. A pane's fields are strings (at most 200 characters), numbers,
  booleans or null; anything else is refused. Pass them as the last argument:
  `log.debug("agents.reset", { paneId })`, or `ctx.log("debug", "agents.reset", { paneId })` in a
  pane process. The four keys above cannot be replaced by a field.
- Read it with `jq 'select(.paneId=="p_4b31")' diagnostics.log`, or `tail -n 20 diagnostics.log`.
  At `maxBytes` the file moves to `diagnostics.log.1` and a new one starts; that is the one
  older file kept.

**Levels.** `debug`, `info`, `warn`, `error`; the default is `info`. A `debug` line is a
trace and costs nothing while it is off, so it stays in the code: turn the subsystem on
when a bug needs it (`logging.namespaces`, for example `{ "agents": "debug" }`), reproduce,
read the file, and turn it off. Remove a trace only when it fires on every keystroke or poll. A
pane process's lines obey the same levels as the server's own. The `PANE_ADE_LOG` variable (`PANE_ADE_LOG=info,agents=debug`) sets the same levels for one run
and wins over the config. A `debug` line reaches the file only; it never counts as a pane's
standing problem.

One path writes it: `createLogger("ns")` (`packages/kernel/core/src/logger.ts`). The loader
logs about a pane under that pane's id, and a pane process's `ctx.log` lines arrive over the
protocol and are logged the same way, so the console, the levels and the file treat them alike.
Two things read what is logged, and neither is a second log: the file, and the loader's
`PaneProblems` (`packages/kernel/loader/src/pane-problems.ts`), which keeps each pane's
warnings and errors until that pane logs an `info` line. `reportPanes` and the doctor's pane
list show those problems. The doctor itself has no log section: its server section names
the file. A level above `warn` hides warnings from the problems as it does from the file.

A trace names the point it sits at, not the bug it was written for. The close path of a pane
leaves `pane.close-hooks`, `pane.close-hooks-done` and `pane.removed`, and the agents
pane leaves `agents.report` and `agents.reset`, so a row that outlives its pane shows which of
them did or did not run.

## Styling

The slot list is generated in [css-hooks/README.md](./css-hooks/README.md); the
toast family is `notification-*`. the `css-hooks` gate step requires a scenario for every
slot; `theme-slots` requires each example theme to style it, unless it only lays things out and is
listed in `scripts/check/theme-slots.structural.ts`.

## Code

- Store and API: `packages/kernel/ui/src/notifications.ts`
- Stack: `packages/kernel/ui/src/ui/NotificationStack.tsx`
- Pane boundary: `packages/kernel/ui/src/ui/ErrorBoundary.tsx`
- Shell boundary: `packages/apps/client/src/ShellBoundary.tsx`
- Server log: `packages/apps/server/src/trpc-log.ts`
- Logger and levels: `packages/kernel/core/src/logger.ts`
- Log file and its rotation: `packages/kernel/loader/src/log-file.ts`
- A pane's logger and its standing problems: `packages/kernel/loader/src/pane-log.ts`, `packages/kernel/loader/src/pane-problems.ts`
- Server's file sink: `packages/apps/server/src/logging.ts`
