# Global error notifications (toasts)

Status: implemented on branch `notification-toast-plan`, 2026-11-16. The
inventory was read from the tree at `ca41ae5`; the design decisions below were
settled in a grilling session and the implementation follows them. Deviations
are recorded under [Implementation notes](#implementation-notes).

## Goal

One small, accessible, themeable surface for failures the user cannot otherwise
see, fed by one reporting path:

- A failed user action shows a one-line summary with the full cause chain behind
  a details toggle, instead of only a browser console line.
- `errorMessage` is the message source for the details and for the summary
  fallback, so the text matches the server and the logs.
- Every failure has exactly one reporter: an inline pane state, an error
  boundary, or the global toast. Never two.
- Server-side request failures are logged where they happen, so a client toast
  does not have to double as the server's log.
- The surface is headless: structural CSS only in `index.css`, visuals through
  `data-pane-ade-slot` and `data-severity`. The default position is bottom-right, but
  custom CSS can move it.

## Non-goals

- Success confirmations, progress toasts, a notification centre or a tray.
- Push-derived product notifications ("agent finished", "task exited"). The
  glossary gives those to a future `features/notifications`; this plan only
  builds the mechanism they could also use.
- Server-originated error broadcasts. Errors stay per client.
- Retrying, undo, or automatic remediation. A toast may offer one explicit
  action, but it does not own retry policy.
- Replacing inline pane errors (editor, markdown, media, explorer, diff,
  tasks list, agent rows). Those are better where the failure belongs.
- Persisting notifications across reload, a notification history, telemetry,
  client-to-server log shipping, or request ids.
- Stable `PaneAdeError` codes and an `errorFormatter` in this pass.
- A configurable position in `pane-ade.json`; custom CSS is the override.
- A connection banner or a toast for socket loss. Failed actions still report.
- Internationalisation.

## Terms

The glossary's distinction matters; do not collapse these words.

| Term             | Meaning here                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Toast**        | The visible box. One presentation of one notification.                                                                                                              |
| **Notification** | A record in the client-side notification store: summary, details, severity, key, count, expiry, optional action. Not a wire concept.                                |
| **Push**         | A one-way server→client socket frame (`state.panes`, `terminal.output`). Never an error channel and never broadcast for an error.                                   |
| **Report**       | A call to `reportError`, which logs the failure once per call and adds the notification. A log-only path calls `console` directly; it is not a report.              |
| **Severity**     | `error`, `warning`, or `info`. `error` is the default. It changes the ARIA role and the default lifetime, not the shape of the toast.                               |
| **Summary**      | The collapsed one-line text: the outer `Error.message`, capped at 200 characters.                                                                                   |
| **Details**      | The full `errorMessage` cause chain, capped at 4096 characters, behind a toggle when it differs from the summary.                                                   |
| **Key**          | Stable identity used to coalesce repeats (`severity` + summary by default, overridable). A repeat while visible increments `count` instead of stacking another box. |
| **Paused**       | A timed toast's expiry does not advance while the pointer or focus is inside the stack, or while the tab is hidden.                                                 |

## Decisions settled by grilling

These are the settled branches; the rest of the document expands them.

| Area                | Decision                                                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ownership           | Kernel `@pane-ade/ui`: `notifications.ts` store plus `NotificationStack`; features import from `@pane-ade/ui`. No `ClientContext`, SDK, or protocol change.                                                         |
| API                 | `notify(input)` for a pre-formed message; `reportError(error, options)` converts with `errorMessage`, logs once, and toasts. `source` is a console prefix, not toast text.                                          |
| Reporting           | `trpcSend` reports automatically; `trpcMutate`/`trpcQuery` stay explicit and keep inline errors; `trpcNotify` stays silent.                                                                                         |
| `trpcSend` options  | Third argument `{ severity?, key? }`; default `error`. Background mutations such as `explorer.watch` use `warning`.                                                                                                 |
| Severities          | `error` sticky; `warning` 6 s; `info` 4 s. Timed toasts pause on hover, focus, and a hidden tab. A warning with an action still uses the 6 s timer.                                                                 |
| Summary/details     | Summary is the outer `Error.message` (first line), capped at 200; details are the full `errorMessage` chain, capped at 4096. A text "details" button appears only when they differ.                                 |
| Dedupe              | Default key `severity + summary`; keep the first summary; increment `count`; preserve an expanded details view; suppress a dismissed key for 1 s.                                                                   |
| Stack               | Bottom-right default, max 4, newest last, per-toast dismissal only. Structural CSS only, no inline positioning, so custom CSS can move it. Above the keymap overlay. Global across workspaces.                      |
| Eviction            | When full, drop the oldest toast overall.                                                                                                                                                                           |
| Presentation        | Icon plus `data-severity`; no visible severity text.                                                                                                                                                                |
| Actions             | One caller-supplied action; the store never retries; dismiss on click.                                                                                                                                              |
| Background failures | Terminal list, agents refresh, and `useAllPanes` fail as deduped warnings.                                                                                                                                          |
| Boot                | Stack mounts in `main.tsx` beside `<App />` so boot failures show during the loading screen. One error toast per failed user feature. `tasks.run` toasts only and drops its diagnostics post.                       |
| Uncaught errors     | Root full-page boundary with message + reload; `runCommand` guard; push-handler throws log only. No connection toast.                                                                                               |
| Logging             | tRPC `onError`: `PaneAdeError` at warn, internal at error with stack; no procedure input. REST: `PaneAdeError` → 400/warn, unexpected → 500/error. `WsHub.send` skips a failing client and closes after 3 failures. |
| Deferred logging    | No client log shipping, no request id, no stable `PaneAdeError` codes in this pass.                                                                                                                                 |
| Tests               | Store tests with a fake clock; static-markup ARIA tests; tRPC mock; server sink/WS tests. RTL/happy-dom deferred.                                                                                                   |
| Delivery            | Eight focused commits; migrate highest-impact paths first: tasks, open actions, restart, then background. Docs: plan status, css-hooks, architecture, and a short `docs/loader.md` section.                         |

## Inventory

How to read the tables: "Logged?" is what the code does today, not what it
should do. "Toast?" is the decision for this plan. `console.*` means the browser
console; server logs mean `createLogger("server")` output on the server's
stdout/stderr.

### Server

| Area / file                                                                                                | Current error handling                                                                                                                                                                                                                                                                                   | Logged?                                                         | Toast?                                                                                |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `packages/kernel/core/src/errors.ts:1-30`                                                                  | `PaneAdeError` carries a `code`, but every throw uses the default `"PANE_ADE_ERROR"`; `errorMessage` joins the cause chain. Nothing consumes `code`.                                                                                                                                                     | No.                                                             | n/a (source of the details and summary fallback).                                     |
| `packages/sdk/src/server/router.ts:11`                                                                     | One tRPC builder for every fragment, no `errorFormatter`. An `PaneAdeError` becomes a plain tRPC `INTERNAL_SERVER_ERROR` with its message; the code is lost.                                                                                                                                             | No.                                                             | n/a.                                                                                  |
| Kernel and feature procedures, for example `packages/apps/composition/src/server/routers/kernel.ts:41-160` | Expected failures throw `PaneAdeError` (`unknown workspace`, `path escapes the workspace`, `unknown pane type`, `git is not installed`, `terminal already running`). Programmer/wiring failures throw `Error` (duplicate ids, contract mismatch, service registry misuse). Both cross tRPC the same way. | No.                                                             | The client shows the message; the server logs it (commit 5).                          |
| `packages/apps/server/src/index.ts:80-85`                                                                  | `fetchRequestHandler` is mounted with no `onError`. A procedure failure returns to the caller and is not written to the server log.                                                                                                                                                                      | No.                                                             | n/a. Commit 5 adds `onError`: PaneAdeError warn, internal error with stack, no input. |
| `packages/apps/server/src/rest.ts:48-57`                                                                   | Catches every data-plane failure, returns `{ error }` with status 400. The client's `apiError` displays it.                                                                                                                                                                                              | No.                                                             | No. Commit 5 maps a thrown PaneAdeError to 400/warn and any other throw to 500/error. |
| `packages/apps/server/src/ws.ts:66-71`                                                                     | `ws.send` is called for every client with no guard; a throwing client can abort the rest of the broadcast.                                                                                                                                                                                               | No.                                                             | No. Commit 5 skips the frame for that client and closes it after 3 failures.          |
| `packages/apps/server/src/ws.ts:86-94`                                                                     | Snapshot failure is caught and logged at `warn`.                                                                                                                                                                                                                                                         | `log.warn` (`[pane-ade:server] snapshot failed: ...`).          | No.                                                                                   |
| `packages/apps/server/src/live-sync.ts:10-58`                                                              | State projection failures are caught and logged at `warn`; config pushes are not guarded.                                                                                                                                                                                                                | `log.warn` (`state projection failed: ...`).                    | No.                                                                                   |
| `packages/apps/server/src/services.ts:85,180`                                                              | A dock pane type missing from the registry warns; a feature `activate` failure is `console.error` only.                                                                                                                                                                                                  | `console.warn` / `console.error`; not the diagnostics log.      | No. Feature activation logging is deferred; it does not move in this pass.            |
| `packages/apps/composition/src/server/manifests.ts:40-43`                                                  | A feature that cannot start is removed from the manifest set and logged once.                                                                                                                                                                                                                            | `console.error` (`feature "x" not started`).                    | No (server-side; the client feature-load toast covers the browser side).              |
| `packages/kernel/loader/src/diagnostics.ts:29-49` + `supervisor.ts:174,363,402`                            | User-feature discovery, reload, crash, and child stderr are written to `<config>/diagnostics.log` plus a 200-entry memory tail.                                                                                                                                                                          | Yes: diagnostics file, some warnings for child stderr/restarts. | No.                                                                                   |
| `packages/apps/server/src/kernel-service.ts:40,44`                                                         | Unknown workspace and path escape throw plain `Error`, unlike the same failures in kernel services (`PaneAdeError`).                                                                                                                                                                                     | No.                                                             | The message reaches the client; classify consistently later.                          |
| `packages/panes/*/src/server/*` (except below)                                                             | Expected failures are `PaneAdeError`; plain `Error` is used for contract and wiring failures (`packages/sdk/src/server/endpoint.ts:23-57`, `packages/kernel/loader/src/load.ts:215-295`).                                                                                                                | No.                                                             | The message reaches the client.                                                       |

### Client: kernel UI and app shell

| Area / file                                                                        | Current error handling                                                                                                                                                                     | Logged?                                               | Toast?                                                                                                                        |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `packages/kernel/ui/src/trpc.ts:73-79`                                             | `trpcQuery` awaits and throws. Every caller owns the catch.                                                                                                                                | Only if the caller logs.                              | No. Queries render where their result belongs; polling and aborted requests must not toast.                                   |
| `packages/kernel/ui/src/trpc.ts:89-94`                                             | `trpcMutate` awaits and throws. Callers catch and either set inline state or log.                                                                                                          | Only if the caller logs.                              | No by default; a caller with no inline surface calls `reportError`.                                                           |
| `packages/kernel/ui/src/trpc.ts:81-83,102-109`                                     | `trpcSend` catches and does `console.error("[pane-ade] <path>: <message>")`; the TODO names `globalNotification.toast`. This is the largest invisible failure path.                        | `console.error` only.                                 | **Yes**, automatically, with `{ severity?, key? }`. This is the central hook; the settled API is `reportError`.               |
| `packages/kernel/ui/src/trpc.ts:117-122`                                           | `trpcNotify` catches and returns `undefined` on purpose (terminal input/resize, one call per keystroke).                                                                                   | No.                                                   | No. Silence is the contract; do not change it without a different rate-limit design.                                          |
| `packages/kernel/ui/src/runtime.ts:176-197`                                        | `openFile` warns when no opener claimed the path; `openLink` warns on an invalid URL or no link opener. The click appears to do nothing.                                                   | `console.warn`.                                       | **Yes** for invalid/refused links and missing openers; a warning also means a feature is missing or broken.                   |
| `packages/kernel/ui/src/runtime.ts:273-280`                                        | A manifest `activate` throw is caught and logged; the rest of the app starts.                                                                                                              | `console.error`.                                      | **Yes**, once at boot: a feature is running without its activation.                                                           |
| `packages/kernel/ui/src/workbench.ts:58-63`                                        | `workspace.activate` failure is caught and logged; the pane never comes into view.                                                                                                         | `console.error`.                                      | **Yes**, the focus action failed.                                                                                             |
| `packages/kernel/ui/src/workbench.ts:125-131` + `core-commands.ts`                 | An unknown command id warns; a command handler that throws is not caught at all (React event handlers do not catch it), so it reaches `window.onerror`/the console with no UI.             | `console.warn` for unknown; nothing for a throw.      | **Yes** for a thrown handler; a warning for an unknown id (a stale keymap/config).                                            |
| `packages/kernel/ui/src/ui/ErrorBoundary.tsx:21-45`                                | Pane render crashes are logged and render an inline `error-boundary` (or `widget-error`) with a reload button.                                                                             | `console.error`.                                      | **No**. It already reports in place; a toast would duplicate. The root fallback is separate (commit 7).                       |
| Every pane view, via `parsePaneConfig` (`packages/kernel/core/src/panes.ts:78-94`) | A malformed stored pane config throws `PaneAdeError` during render; the pane boundary catches it and shows "failed to render".                                                             | `console.error` (through the boundary).               | **No**. The boundary is the reporter; the toast path never parses pane configs.                                               |
| `packages/kernel/ui/src/push.ts:11-22,67-75`                                       | `parsePushFrame` returns `null` for malformed JSON; a frame that fails a subscription schema is dropped; a throwing handler aborts the remaining handlers and escapes the socket listener. | Nothing.                                              | **No.** Log a malformed frame once per topic; catch a handler per subscription and log. High-frequency topics must not toast. |
| `packages/kernel/ui/src/ws.ts:25-34`                                               | Close sets `connected = false` and resets push state; `reconnecting-websocket` retries with backoff. No user-visible "reconnecting" state.                                                 | Nothing.                                              | No. No connection toast; a failed action reports instead.                                                                     |
| `packages/kernel/ui/src/all-panes.ts:43-50`                                        | A background `pane.list` for a workspace not yet seen fails into `.catch(() => undefined)`; lists lose that workspace's panes silently.                                                    | Nothing.                                              | **Yes**, warning, deduped per workspace. This is a real data gap.                                                             |
| `packages/kernel/ui/src/api.ts:1-9`                                                | `apiError` reads `{ error }` from a failed response or returns a fallback; it does not log.                                                                                                | No.                                                   | No. The caller renders or reports.                                                                                            |
| `packages/kernel/ui/src/features.ts:8-21,29-34`                                    | `callFeature` throws the feature's message; `reportFeatureError` posts to `/api/features/<id>/report` and swallows the post failure.                                                       | Server diagnostics if the post succeeds.              | No for the call itself; the caller decides.                                                                                   |
| `packages/apps/client/src/App.tsx:35-92,125-161`                                   | The push bridge validates kernel topics; no shell boundary. The app returns `<LoadingScreen />` until config, snapshot and CSS are ready.                                                  | Nothing beyond React's default.                       | The stack mounts beside App in `main.tsx`, so boot toasts render during the loading screen.                                   |
| `packages/apps/client/src/main.tsx:15-29`                                          | No error boundary around `<App />`; a render crash in the shell unmounts the root and leaves a blank page.                                                                                 | React's console error.                                | No toast; a full-page `ShellBoundary` with a reload button replaces the blank page (commit 7).                                |
| `packages/apps/client/src/features.ts:51-101`                                      | A user feature whose client bundle fails to import or collides is skipped; the built-in it targeted stays.                                                                                 | `console.error` + `reportFeatureError` (diagnostics). | **Yes**, one error per failed feature at boot: the user sees a missing feature or an `UnknownPane` placeholder but not why.   |
| `packages/apps/client/src/boot-cache.ts:17-26,68-110`                              | Bad cache, quota, and offline CSS reads are intentionally swallowed.                                                                                                                       | No.                                                   | No. Expected, and the fallback is the loading screen.                                                                         |

### Client: features

| Area / file                                                                                                  | Current error handling                                                                                                                                                             | Logged?                              | Toast?                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **bar** — `packages/panes/bar/src/client/CommandButton.tsx:20-23`                                            | Buttons call `runCommand`; an unknown command renders disabled; a handler throw is uncaught.                                                                                       | Nothing.                             | Handled by the kernel `runCommand` wrapper: **yes** for a throw, warning for unknown.                                                                                       |
| **agents** — `packages/panes/agents/src/client/ParallelAgents.tsx:43-56,84-97,132-136`                       | Spawn and discard failures are stored per row/action and rendered with `role="alert"`; discard offers "discard anyway".                                                            | Nothing.                             | **No**. The inline `role="alert"` is the reporter.                                                                                                                          |
| **agents** — `packages/panes/agents/src/client/manifest.tsx:99-105`                                          | The snapshot/agent refresh promise rejects into `() => {}`; the pane keeps the old list with no indication.                                                                        | Nothing.                             | **Yes**, warning, deduped. A stale agent list is misleading.                                                                                                                |
| **editor** — `packages/panes/editor/src/client/EditorPane.tsx:84-98,205-215`                                 | Read failure sets `error`; save failure sets `saveProblem`; both render `data-pane-ade-slot="error-message"`. No log.                                                              | Nothing.                             | **No**. The failure is visible next to the text and the pane keeps the draft.                                                                                               |
| **editor** — `packages/panes/editor/src/client/EditorPane.tsx:126-131,308` + `markdown/MarkdownPane.tsx:197` | A file-link resolution error renders `link-error`.                                                                                                                                 | Nothing.                             | No (inline).                                                                                                                                                                |
| **editor** — `packages/panes/editor/src/client/manifest.tsx:68-81`                                           | Creating/splitting the editor pane on file open catches and logs `[pane-ade] open file: ...`; the click silently does nothing on screen.                                           | `console.error`.                     | **Yes**. This is a user action with no pane yet, so there is no inline surface.                                                                                             |
| **editor** — `packages/panes/editor/src/client/languages.ts:17-20`                                           | A grammar load failure warns and returns an empty extension; the file still opens without highlighting.                                                                            | `console.warn`.                      | No. Expected degradation.                                                                                                                                                   |
| **editor (markdown)** — `packages/panes/editor/src/client/markdown/MarkdownPane.tsx:52-65`                   | Read failure renders `markdown-error` with the message; Mermaid render failure renders its own error.                                                                              | Nothing.                             | No (inline).                                                                                                                                                                |
| **explorer** — `packages/panes/explorer/src/client/state.ts:115-164` + `ExplorerPane.tsx:259-275,430-446`    | Directory listing and changelist failures are stored per path and rendered as `explorer-error` with a retry button; "not a git repository" and "workspace unavailable" are states. | Nothing.                             | **No**. The tree shows the failure where the directory would be.                                                                                                            |
| **git** — `packages/panes/git/src/client/DiffPane.tsx:33-39,130`                                             | A diff read failure renders `error-message` in the pane.                                                                                                                           | Nothing.                             | No (inline).                                                                                                                                                                |
| **git** — `packages/panes/git/src/client/manifest.tsx:46-59`                                                 | Creating/splitting a diff pane catches and logs `[pane-ade] open diff: ...`; the click does nothing on screen.                                                                     | `console.error`.                     | **Yes**. No pane exists yet, so inline is impossible.                                                                                                                       |
| **media** — `packages/panes/media/src/client/source.ts:45-74` + `ImagePane.tsx:251-257` / `VideoPane.tsx:81` | Probe failure renders `media-error` with retry; decode failure renders the same.                                                                                                   | Nothing.                             | No (inline).                                                                                                                                                                |
| **search** — `packages/panes/search/src/client/SearchPane.tsx:67-131,268-277`                                | Both searches catch and collapse to `searchFailed`; the UI says only "search failed". Aborts are correctly ignored.                                                                | Nothing.                             | **No** while typing (would spam), but log the message and show it inline. A toast is only for an explicit action that fails.                                                |
| **tasks** — `packages/panes/tasks/src/client/run-task.ts:45-52`                                              | A run failure calls `reportFeatureError("tasks", message)`; no state and no UI. The failure is invisible unless someone reads `diagnostics.log`.                                   | `diagnostics.log` only.              | **Yes**, toast only. Drop the diagnostics post: `reportFeatureError` is for load/render failures, not a failed command.                                                     |
| **tasks** — `packages/panes/tasks/src/client/refresh.ts:16-42` + `TasksPaneView.tsx:46`                      | List failures set `error`, rendered as `tasks-error`.                                                                                                                              | Nothing.                             | No (inline).                                                                                                                                                                |
| **terminal** — `packages/panes/terminal/src/client/manifest.tsx:61-66`                                       | The initial/list refresh warns and keeps the old state; rows show `…`.                                                                                                             | `console.warn`.                      | **Yes**, warning, deduped.                                                                                                                                                  |
| **terminal** — `packages/panes/terminal/src/client/TerminalPane.tsx:108-125`                                 | WebGL addon and `fit()` failures are caught and ignored; xterm falls back.                                                                                                         | Nothing.                             | No. Expected capability fallbacks.                                                                                                                                          |
| **terminal** — `packages/panes/terminal/src/client/TerminalPane.tsx:127,165,242` + `manifest.tsx:53-59`      | Input/resize use `trpcNotify` (silent), and so does the pane's restart button; the `terminal.restart` command uses `trpcSend`. A failed restart button leaves the pane "starting". | Nothing for notify; `trpcSend` logs. | Central `trpcSend` toast for the command. Migrate the restart button to `trpcMutate` with a catch that resets the state and calls `reportError`; no toast for input/resize. |
| **web** — `packages/panes/web/src/client/WebPane.tsx:24-34,80`                                               | Invalid/unsupported URL in the address bar renders `error-message`.                                                                                                                | Nothing.                             | No (inline).                                                                                                                                                                |
| **web** — `packages/panes/web/src/client/open-link.ts:38-55`                                                 | Pane create/split failure catches and logs `[pane-ade] web.openLink: ...`; the link click does nothing on screen.                                                                  | `console.error`.                     | **Yes**. Remove the direct log; `reportError` does both.                                                                                                                    |

### What is invisible to the user today

These are the failures with no visible state at all; they are the migration
targets.

1. Every `trpcSend` failure: create/split/close/activate a pane, workspace
   create/remove/activate, dock size/collapse/reset, explorer watch,
   terminal restart, and any feature that uses the same helper.
2. Pane creation for a link or a file: `web.openLink`, `git.openDiff`,
   `editor.openFile`.
3. `tasks.run` (the only current trace is `diagnostics.log`).
4. A command handler throw from the bar, a command menu, or the keymap.
5. Background refreshes: `agents.changed` refetch, terminal list, `useAllPanes`.
6. A user feature that failed to load: the app starts, but the reason is only in
   the console and diagnostics.
7. A throwing push handler; a schema-invalid push frame (state silently stale).
8. A shell render crash: blank page, console only.
9. Server-side: every tRPC request failure and every REST data-plane failure is
   not in the server log. The client sees an error; an operator or an agent
   reading the server log sees nothing.
10. Search failure detail (the pane says "search failed"), and a failed
    `WsHub` send to one client.

## Existing push and notification machinery: not the error channel

- `packages/kernel/protocol/src/push.ts:60-70` is a closed catalog of kernel
  push topics. Feature pushes carry their own schema.
- `ModulePublisher` (`packages/sdk/src/server/manifest.ts:42-44`) is wired in
  `packages/apps/server/src/live-sync.ts:33-36`; `WsHub.send` broadcasts the
  frame to every connected client.
- `packages/apps/client/src/App.tsx:70-77` forwards every unclaimed push to
  `getRuntime().notifyNotification`, and features subscribe through
  `ClientContext.onNotification`.

None of that fits an error caused by one client's action:

- It broadcasts. The architecture is explicit that errors go back to the
  caller and are never broadcast, so one client's failure cannot desynchronise
  another.
- It has no request correlation, id, or acknowledgement.
- It would make every open client show a toast for one client's keystroke.

A future `notice` push for server-originated events (a feature process crashed,
a provider is unavailable) could feed the same store on the client, but it is a
different producer and is out of scope. The glossary's "notification" stays the
user-facing concept; the wire word stays "push".

There is no toast or notification code today, other than the glossary entry and
the TODO in `trpc.ts`.

## Proposed design

### Ownership and location

The toast surface is a kernel **mechanism**, not a feature:

- It has no product noun and every feature (built-in or user) needs it.
- Placement rule 4 (mechanism) wins over rule 1 (a user-visible capability):
  the capability that fails owns the message, the kernel owns the surface.
- A future `features/notifications` may own product policy and push-derived
  items. It would call the same store or render in the same region; it does not
  own the error path.

Files:

| File                                                   | Owns                                                                                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `packages/kernel/ui/src/notifications.ts`              | Types, zustand store, `notify`, `reportError`, `dismiss`, `clear`, `useNotifications`. One module, no React component. |
| `packages/kernel/ui/src/ui/NotificationStack.tsx`      | One exported component, the stack, the details toggle, the pause/sweep timer, the accessible markup.                   |
| `packages/kernel/ui/src/index.ts`                      | Export the store and the stack alongside `useStore`, `workbench`, `push`.                                              |
| `packages/apps/client/src/main.tsx`                    | Mount `<NotificationStack />` beside `<App />`, outside the loading gate.                                              |
| `packages/apps/client/src/ShellBoundary.tsx`           | Full-page shell fallback for a render crash, reusing the error-boundary slots.                                         |
| `packages/apps/client/src/index.css`                   | Structural positioning only: a bottom-right default that custom CSS can override.                                      |
| `packages/apps/client/css-hooks/scenarios.tsx`         | Scenarios for the toast stack and the shell fallback, so every slot is documented.                                     |
| `packages/kernel/ui/src/notifications.test.ts`         | Store behavior with a controllable clock.                                                                              |
| `packages/kernel/ui/src/ui/NotificationStack.test.tsx` | Markup and ARIA, rendered to static markup like the other shell tests.                                                 |
| `docs/loader.md`                                       | A short section for user-feature authors: `notify`/`reportError`, defaults, one-reporter rule.                         |

### How features and the kernel reach it

Use a module import from `@pane-ade/ui`, exactly like `trpcSend`, `useStore` and
`workbench`:

```ts
import { reportError, notify, useNotifications } from "@pane-ade/ui";
```

Why not `ClientContext`:

- `packages/kernel/ui/src/trpc.ts` is the central hook and has no
  `ClientContext`. Injecting would put the hook in every feature instead.
- Features already import `@pane-ade/ui`; user features receive it as a host module
  through the import map (`packages/apps/client/src/host.ts:18-28`), so they get
  the same API with no SDK contract change.
- `ClientContext` exists for capabilities the shell must wire per activation
  (openers, subscriptions). The notification store is a singleton like the
  layout store and the push client.

No `@pane-ade/sdk` change, no contract version bump, no `@pane-ade/protocol` change.

### API

```ts
export type NotificationSeverity = "error" | "warning" | "info";

export interface NotificationAction {
  readonly label: string;
  run(): void | Promise<void>;
}

export interface NotificationInput {
  /** Collapsed one-line summary. Capped at 200 characters by the store. */
  readonly message: string;
  /** Full cause chain. Capped at 4096; omit when it adds nothing. */
  readonly details?: string;
  /** Defaults to "error": a bare notification is a failure the user should see. */
  readonly severity?: NotificationSeverity;
  /** Stable identity for coalescing. Defaults to `${severity}\0${message}`. */
  readonly key?: string;
  /** 0 or null keeps it until dismissed. Omit for the severity default. */
  readonly timeoutMs?: number | null;
  readonly action?: NotificationAction;
}

export interface Notification {
  readonly id: string;
  readonly key: string;
  readonly message: string;
  readonly details: string | null;
  readonly severity: NotificationSeverity;
  readonly count: number;
  readonly createdAt: number;
  readonly expiresAt: number | null;
  readonly action?: NotificationAction;
}

export interface NotificationStore {
  readonly items: readonly Notification[];
  /** The new id, the existing id on coalesce, or null when rate-limited. */
  notify(input: NotificationInput): string | null;
  dismiss(id: string): void;
  clear(): void;
  /** Remove timed-out items. `now` is explicit so tests do not need a clock. */
  sweep(now: number): void;
  /** Freeze timed expiries; a second pause is a no-op. */
  pause(now: number): void;
  /** Resume frozen expiries; a timed item added while paused keeps its full time. */
  resume(now: number): void;
}

export interface ReportErrorOptions {
  readonly severity?: NotificationSeverity;
  readonly key?: string;
  readonly timeoutMs?: number | null;
  readonly action?: NotificationAction;
  /** Console prefix, for example "trpc.pane.create". Not shown in the toast. */
  readonly source?: string;
}

export const useNotifications: UseBoundStore<StoreApi<NotificationStore>>;
export function notify(input: NotificationInput): string | null;
export function dismiss(id: string): void;
export function clearNotifications(): void;

/** Log once, then notify. The summary/details come from `errorMessage`. */
export function reportError(error: unknown, options?: ReportErrorOptions): string | null;
```

- `reportError` derives:
  - `full = errorMessage(error)` (the details source, and the fallback).
  - `summary = error instanceof Error ? firstLine(error.message).trim() || full : full`.
  - `details = cap(full, 4096)`.
  - It caps the summary at 200 characters. If the capped details equal the
    summary, `details` is stored as `null` and no toggle renders.
  - It logs once with `console.error` for `error` and `console.warn` for
    `warning`/`info`, prefixed `[pane-ade] <source>: <full>`, with the original error
    as the second argument.
- `notify` is the lower-level store API for a message that is already
  user-facing; it does not log. It applies the same 200/4096 caps and drops
  details that equal the message. It returns `null` when the key is still in
  its one-second post-dismissal rate limit. A log-only path (a push handler, an
  error boundary) calls `console` directly; it does not use `reportError` and
  then suppress the toast.
- `parsePaneConfig` stays out of the toast path. It runs during render, and its
  `PaneAdeError` is the pane boundary's job; `errorMessage` is the source for
  everything that does report.
- IDs use `newId("toast")` (`packages/kernel/core/src/ids.ts:1-3`), so they are
  unique without a module counter.
- The store is a factory for tests:
  `createNotificationStore(now?: () => number)`, with the singleton created at
  module load. Tests use a fake clock; app code uses the singleton. This mirrors
  `createLogger`'s injectable sink.
- The TODO at `packages/kernel/ui/src/trpc.ts:81-83` is resolved by commit 4.
  Per `AGENTS.md`, keep the comment until the implementation is approved; say
  so when removing it.

### Summary, details and limits

- The collapsed line is the outer `Error.message` first line, not the full
  `errorMessage`. `errorMessage` joins causes with `": "`, so using it for the
  summary would put the whole chain in the collapsed line and leave the toggle
  with nothing new. An empty outer message falls back to the full chain.
- The details view is `errorMessage`, which keeps the cause chain. It is capped
  at 4096 characters; the summary at 200. Both caps live in the store, so a
  caller cannot bypass them.
- The details button renders only when `details` exists and differs from the
  summary. It is a text button labelled "details" / "hide details", with
  `aria-expanded` and `aria-controls` pointing at the details body.
- Expansion is view state in the stack, keyed by notification id. Coalescing
  keeps the id, so an expanded view stays open when a duplicate arrives; it is
  discarded when the notification is dismissed.

### Severity, lifetime, pause

| Severity  | Default lifetime       | ARIA                       | Use                                                             |
| --------- | ---------------------- | -------------------------- | --------------------------------------------------------------- |
| `error`   | Sticky until dismissed | `role="alert"` (assertive) | A user action failed: mutation, open, run, command.             |
| `warning` | 6 s                    | `role="status"` (polite)   | Background/degraded: refresh failed, feature activation failed. |
| `info`    | 4 s                    | `role="status"` (polite)   | Non-failure notices; no producer in this plan.                  |

- Timed toasts pause while the pointer or keyboard focus is inside the stack,
  and while the tab is hidden (`visibilitychange`). The stack calls
  `pause(now)` on entry and `resume(now)` on exit; the store freezes each timed
  item's remaining milliseconds and `sweep` ignores frozen items. A timed item
  added while paused starts with its full timeout when the stack resumes. There
  is one stack-level pause, not a timer per toast; errors are sticky and
  unaffected. The component may stop its interval while paused, but correctness
  does not depend on it.
- A warning with an action still uses the 6 s timer. The action may disappear
  before it is pressed; that is the accepted trade-off for one consistent
  warning lifetime.
- Errors are sticky and have no pause behavior.
- The `info` level has no producer yet. It exists so a future informational
  notice does not have to reuse `warning` or `error`.

### Dedupe, rate limit, eviction

- **Key.** Default `severity + "\0" + summary`; callers may pass an explicit
  `key` for a grouped operation. Explicit keys still obey "keep the first
  summary".
- **Coalesce while visible.** A matching key increments `count`, keeps the
  first summary and details, refreshes `expiresAt` (if timed), and does not add
  another box. `count > 1` renders `×N`.
- **Rate limit after dismissal.** A dismissed or expired key is suppressed for
  1 s per store, so a flapping failure cannot re-open the box on every retry.
  The log still records every occurrence.
- **Cap at four, evict oldest overall.** When a fifth arrives, the oldest item
  is removed, whatever its severity. This can drop an unread sticky error; it is
  the simplest rule and was chosen over a severity-aware eviction.
- **No dedupe across severities.** An error and a warning with the same text are
  different facts.
- **No toast for high-frequency paths.** `trpcNotify` (terminal input/resize),
  aborted searches, boot-cache reads, and WebGL/fit fallbacks stay silent.
  Coalescing is not a license to report them.
- **Global scope.** One stack for the whole client, across workspaces and dock
  panes. A failure from workspace A stays visible after switching to B; the
  message names the operation, not the workspace.
- **No persistence.** A reload starts empty.

### Presentation and accessibility

Markup shape:

```tsx
<section data-pane-ade-slot="notification-stack" aria-label="Notifications">
  <div
    role={item.severity === "error" ? "alert" : "status"}
    aria-live={item.severity === "error" ? "assertive" : "polite"}
    aria-atomic="true"
    data-pane-ade-slot="notification"
    data-severity={item.severity}
  >
    <Icon name={item.severity === "error" ? "circle-alert" : "info"} aria-hidden="true" />
    <div data-pane-ade-slot="notification-body">
      <p data-pane-ade-slot="notification-message">{item.message}</p>
      {item.details && (
        <>
          <Button
            size="xs"
            variant="ghost"
            data-pane-ade-slot="notification-details"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={toggleDetails}
          >
            {expanded ? "hide details" : "details"}
          </Button>
          {expanded && (
            <p id={detailsId} data-pane-ade-slot="notification-details-body">
              {item.details}
            </p>
          )}
        </>
      )}
      {item.count > 1 && <span data-pane-ade-slot="notification-count">×{item.count}</span>}
    </div>
    {item.action && (
      <Button size="xs" variant="outline" data-pane-ade-slot="notification-action">
        {item.action.label}
      </Button>
    )}
    <Button
      size="icon"
      variant="ghost"
      aria-label="Dismiss notification"
      data-pane-ade-slot="notification-dismiss"
    >
      <Icon name="x" />
    </Button>
  </div>
</section>;
```

- `role="alert"` is assertive and announced immediately; `role="status"` is
  polite. Do not put `aria-live` on both the container and the item.
- Never move focus. The toast is a passive announcement; its buttons join the
  tab order after the app. Do not autofocus, and do not use a modal.
- The dismiss button has an accessible name. The action button uses its visible
  label. The details button uses its visible label and exposes its state. The
  severity icon is decorative; the role carries the severity.
- `Escape` dismisses the toast whose button has focus (local `onKeyDown`), not a
  global shortcut.
- Severity is not conveyed by colour alone: the icon and `data-severity` are
  present, and the role announces it.
- Empty store renders `null`; no empty landmark in the DOM.
- The stack is global and sits above the keymap overlay (z-index 60; keymap 40,
  menus 50). Toasts do not steal focus or block the modal.
- Newest last: DOM order is oldest → newest, so the newest sits at the bottom of
  the fixed stack, closest to the corner. The cap drops the oldest.
- Per-toast dismissal only; no "dismiss all" button and no global clear
  shortcut.
- Structural CSS: `position: fixed; right: 16px; bottom: 16px; z-index: 60`, a
  column, `pointer-events: none` on the stack and `auto` on each toast,
  `max-width: min(420px, 100vw - 32px)`, and text wrapping. No colours, no
  animation, no inline style. The `[data-pane-ade-slot="notification-stack"]` rule is
  the override point: a theme's later stylesheet can set `inset` (for example
  `inset: auto auto 24px 24px`) or `right: auto; left: 16px` to move the stack.
  Do not use `!important`.
- A theme may animate; respect `prefers-reduced-motion` in that theme, not in
  structural CSS.
- New slots must be in the css-hooks scenarios or `check:css-hooks` fails:
  `notification-stack`, `notification`, `notification-body`,
  `notification-message`, `notification-details`,
  `notification-details-body`, `notification-count`, `notification-action`,
  `notification-dismiss`.

### Logging policy

There is one client reporter, `reportError`, and one server reporter, the tRPC
`onError` hook. Everything else either has an inline surface or is silent by
design.

| Situation                                  | Browser console                                                | Server log                                                        | Toast |
| ------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------- | ----- |
| `trpcSend` failure (error)                 | `console.error("[pane-ade] trpc.<path>: <full>", error)`       | `onError`: PaneAdeError warn, internal error with stack; no input | Yes   |
| `trpcSend` failure (warning option)        | `console.warn(...)`                                            | Same                                                              | Yes   |
| `trpcMutate`/`trpcQuery` with no inline UI | Same, via `reportError(error, { source: "<owner>.<action>" })` | Same                                                              | Yes   |
| `trpcMutate`/`trpcQuery` with inline UI    | No (expected failure; the UI is the report)                    | Same                                                              | No    |
| Error boundary render crash                | `console.error("[pane-ade] <label> crashed:", error)`          | No (client-side)                                                  | No    |
| Push handler throw / invalid push frame    | `console.error`/`console.warn` once per topic                  | No                                                                | No    |
| Command handler throw                      | `console.error("[pane-ade] command.<id>: <full>", error)`      | No                                                                | Yes   |
| Feature client bundle fails to load        | `reportError` + `reportFeatureError`                           | `diagnostics.log`                                                 | Yes   |
| Feature server activation fails            | No browser                                                     | `console.error` (stays for now; activation logging is deferred)   | No    |
| REST data-plane failure                    | No (inline pane)                                               | PaneAdeError → 400/warn; unexpected → 500/error                   | No    |
| WsHub send failure                         | No                                                             | Server warn; skip the client, close after 3                       | No    |
| Socket disconnect                          | No                                                             | No                                                                | No    |
| Abort, boot cache, WebGL/fit, `trpcNotify` | No                                                             | No                                                                | No    |

Rules:

- **A reported toast is always logged**, once per call, by the same
  `reportError` call (`console.error` for `error`, `console.warn` for
  `warning`/`info`). A catch that calls `reportError` must not also
  `console.error`; that is the duplicate noise the current code would produce
  after migration. `notify` is for a message the caller has already decided is
  user-facing; it does not log.
- **An inline error is not logged again.** Editor read/save, media, explorer,
  diff, tasks list, and agent rows are expected failures whose surface is the
  pane. `console.debug` is acceptable while diagnosing; no `console.error`.
- **A silent path stays silent.** `trpcNotify` is the one deliberate exception;
  its doc comment explains why. Do not add a warning "just in case" per
  keystroke.
- **Log every occurrence, coalesce only the toast.** Console and server logs are
  for diagnosis; dropping lines loses the second failure's context. The stack
  count is the compressed signal.
- **Browser logs are per-tab and disappear.** Server logs use
  `createLogger("server")`/`createLogger("trpc")` with a timestamp and the
  `PANE_ADE_LOG` level. User-feature failures keep using `diagnostics.log`. No client
  log shipping and no request id in this pass.
- **Server log content**: procedure path, tRPC code, HTTP status, and the full
  `errorMessage` (which keeps the cause). A stack only for
  `INTERNAL_SERVER_ERROR` or a non-`PaneAdeError` cause. Do not log the procedure
  input.
- **One log-and-rethrow is not a pattern.** If a layer adds context, it throws a
  new error with `cause` and lets the boundary log once; it does not log first.
- **Stable `PaneAdeError` codes are deferred.** Every throw currently uses
  `"PANE_ADE_ERROR"`, so an `errorFormatter`/`adeCode` would add no information yet.
  The server classifies by walking `cause` for `PaneAdeError`; the client uses the
  message.

### Central versus local handling

| Call type / caller                       | Policy                                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `trpcSend`                               | Automatic `reportError`, with optional `{ severity, key }`. No caller catch. The TODO is replaced.    |
| `trpcNotify`                             | Silent forever.                                                                                       |
| `trpcQuery`                              | Caller catches and renders in place. Background queries with no surface call `reportError` (warning). |
| `trpcMutate` with a resulting pane/state | Caller catches and renders in place.                                                                  |
| `trpcMutate` with no surface             | Caller `.catch((error) => reportError(error, { source: ... }))`. One reporter.                        |
| Non-tRPC user action (open link/file)    | `reportError` in the kernel wrapper, not in every opener.                                             |
| Render failure                           | Error boundary; inline surface, no toast.                                                             |
| Background/high-frequency push           | Catch and log per handler; no toast.                                                                  |

There is deliberately no "auto-toast every tRPC error" link. The same
`trpcMutate` call can be a local save (inline) or a fire-and-forget action (no
surface); only the caller knows which. A link-level default would either double
report or force every inline surface to suppress it.

`trpcSend` gains a third parameter:

```ts
export interface TrpcSendOptions {
  severity?: NotificationSeverity;
  key?: string;
}
export function trpcSend<P extends keyof TrpcMutations>(
  path: P,
  input?: TrpcMutations[P]["input"],
  options?: TrpcSendOptions,
): void;
```

`explorer.watch` and similar background calls pass
`{ severity: "warning", key: "explorer.watch" }`. The default stays `error`.

Double-reporting to remove during migration:

| Site                                                      | Today                                   | After                                       |
| --------------------------------------------------------- | --------------------------------------- | ------------------------------------------- |
| `packages/kernel/ui/src/trpc.ts:106-108`                  | `console.error`                         | `reportError` only                          |
| `packages/panes/web/src/client/open-link.ts:53-55`        | `console.error`                         | `reportError` only                          |
| `packages/panes/git/src/client/manifest.tsx:59`           | `console.error`                         | `reportError` only                          |
| `packages/panes/editor/src/client/manifest.tsx:81`        | `console.error`                         | `reportError` only                          |
| `packages/panes/tasks/src/client/run-task.ts:52`          | `reportFeatureError` (diagnostics only) | `reportError` only; no diagnostics post     |
| `packages/panes/terminal/src/client/manifest.tsx:65`      | `console.warn`                          | `reportError(..., { severity: "warning" })` |
| `packages/panes/terminal/src/client/TerminalPane.tsx:242` | `trpcNotify` (silent)                   | `trpcMutate` + reset state + `reportError`  |
| `packages/panes/agents/src/client/manifest.tsx:105`       | silent `() => {}`                       | `reportError(..., { severity: "warning" })` |
| `packages/kernel/ui/src/all-panes.ts:49`                  | silent `() => undefined`                | `reportError(..., { severity: "warning" })` |
| `packages/kernel/ui/src/workbench.ts:63`                  | `console.error`                         | `reportError`                               |
| `packages/kernel/ui/src/runtime.ts:181,189,193`           | `console.warn`                          | `reportError(..., { severity: "warning" })` |

## Migration

Each step is one commit, leaves the app working, and adds its own test. Later
steps run `bun run verify`; this plan commit does not.

### 1. This plan

Docs only. No runtime change. Commit with `--no-verify`.

### 2. Notification store

- Add `packages/kernel/ui/src/notifications.ts` with the types, factory, store,
  `notify`, `reportError`, `dismiss`, `clear`, `useNotifications`, `pause`, and
  `resume`.
- Export from `packages/kernel/ui/src/index.ts`.
- Tests (`notifications.test.ts`, fake clock): default severity is `error`;
  a bare call is sticky; explicit `warning`/`info` expiry; coalescing by key
  increments `count`, keeps the first summary/details and refreshes expiry;
  explicit keys do not merge different messages; the four-item cap evicts the
  oldest overall; dismiss/clear; the post-dismissal rate limit; `pause` freezes
  timed items and `resume` restores their remaining time; a timed item added
  while paused gets its full time on resume; `sweep` is pure with respect to
  `now`.
- `reportError` test (spy on console): summary is the outer message's first
  line; details are the full `errorMessage` including `cause`; non-Error falls
  back to `errorMessage`; 200/4096 caps; one console line at the right level;
  one notification; a second identical call coalesces the toast but still logs.
  There is no log-only or toast-only mode to test.

### 3. Stack component and shell mount

- Add `NotificationStack.tsx` (one exported component; no props) using the
  store, the details expansion state, one `setInterval` that calls
  `sweep(Date.now())` with cleanup, and the pause/resume handlers for
  pointer/focus/`visibilitychange` that stop/restart the interval around
  `pause(now)`/`resume(now)`.
- Mount it in `main.tsx` beside `<App />`, outside the loading gate, so boot
  failures render during the loading screen. It must not depend on config.
- Wrap the stack in the existing `ErrorBoundary` (`label="notifications"`,
  `inline`) so a toast bug cannot take down the app.
- Add `ShellBoundary` and wrap `<App />` in it. It renders the error-boundary
  slots with "pane-ade failed to render", the message, and a "reload app" button; it
  logs once and does not toast.
- Structural CSS in `packages/apps/client/src/index.css`: bottom-right default,
  no inline positioning, no `!important`, so custom CSS can move the stack. No
  colours or animation.
- Add css-hooks scenarios under `shared`: one error expanded with a count,
  details and an action; one collapsed warning; the shell fallback. Render both
  details states so `notification-details` and `notification-details-body` are
  documented. Seed with `seedStore(useNotifications, { items: [...] })` and
  clear it in a `beforeEach`/scenario reset. Run `bun run docs:css-hooks`.
- Tests (`NotificationStack.test.tsx`, `renderToStaticMarkup`): empty renders
  nothing; error has `role="alert"`, `aria-live="assertive"`,
  `aria-atomic="true"`, message, `×N`, action label and dismiss name; warning
  has `role="status"`; details button only when details differ, with
  `aria-expanded`/`aria-controls`; no `autofocus`; DOM order is oldest→newest;
  the stack carries `data-pane-ade-slot`; the icon carries `data-severity`.
  Dismiss and action are covered at the store level. `Escape`, hover and focus
  wiring are component behavior not covered by static markup; `pause`/`resume`
  cover the timer logic at the store level. RTL remains deferred.

### 4. tRPC hook

- `trpcSend` stops logging through `console.error` and calls
  `reportError(error, { source: "trpc." + path, ...options })`. Remove the TODO
  (with the approval `AGENTS.md` requires) or rewrite it to the new API if the
  removal is not approved in the same change.
- Add the third `TrpcSendOptions` parameter (`severity`, `key`); default error.
- Tests (`trpc.test.ts`): `mock.module("@trpc/client", ...)` before importing
  `trpc.ts` so a mutation rejects; one `trpcSend` produces one notification and
  one console line; two identical failures coalesce; a warning option uses
  `console.warn` and the warning lifetime; `trpcNotify` produces none; a cause
  chain reaches the details. (If `mock.module` cannot isolate the module-level
  client, factor the failure handler into a pure exported function and test
  that, but keep the hook in `trpcSend`.)

### 5. Server request logging

- Add `onError` to `fetchRequestHandler` in `packages/apps/server/src/index.ts`.
  Extract a `logTrpcError` into `packages/apps/server/src/trpc-log.ts` with an
  injectable logger/sink so it is testable without HTTP.
- Log path, type, tRPC code, HTTP status, and the full `errorMessage`; `PaneAdeError`
  at warn, `INTERNAL_SERVER_ERROR`/non-`PaneAdeError` at error with a stack. No
  procedure input. Detect `PaneAdeError` by walking `cause` if tRPC preserves it;
  otherwise classify on code/message and say so in the comment.
- Guard `WsHub.send` per client: catch a `ws.send` throw, log once, skip that
  client for the frame, and close it after 3 failures.
- REST: a thrown `PaneAdeError` returns 400 and logs at warn; any other throw
  returns 500 and logs at error. Keep the route handlers' own statuses.
- Tests: `trpc-log.test.ts` with a fake sink: PaneAdeError warn, plain Error error
  with a stack, path and code included, input absent. `ws.test.ts`: a throwing
  client does not stop the next client, it is skipped, and it is closed after 3
  failures. `rest.test.ts`: PaneAdeError 400/warn, other 500/error.
- Do not add `errorFormatter`/`adeCode` yet: every `PaneAdeError` uses the default
  code. Revisit when feature-specific codes exist.

### 6. Invisible feature actions

One commit (or two if the diff stays readable), highest impact first: tasks,
the open actions, terminal restart, then the background refreshes.

- `tasks.run`: replace `reportFeatureError` with `reportError`; do not keep the
  diagnostics post. A failed command is not a broken feature.
- `web.openLink`, `git.openDiff`, `editor.openFile`: replace `console.error`
  with `reportError`; do not catch again in the caller.
- `terminal` refresh, `agents` refresh, `useAllPanes`: warning severity,
  deduped keys. Do not toast on every reconnect.
- `terminal` restart button: replace `trpcNotify` with `trpcMutate`, catch,
  reset the pane state to "exited", and call `reportError`; the command's
  `trpcSend` stays automatic.
- `workbench.focusPane`: `reportError`.
- `workbench.runCommand`: try/catch around the handler; `reportError` with
  `source: "command.<id>"`. Unknown command: warning.
- `runtime.openFile`/`openLink`: wrap the opener call itself, not just the
  lookup, so a throwing user-feature opener is reported; warning for
  invalid/refused, error for a thrown opener.
- Tests: update each existing `@pane-ade/ui` mock to include `reportError` and assert
  the source/message; `open-link.test.ts` already tests the cause chain, move
  the assertion from `console.error` to the reporter. Add one test per migrated
  operation, not a broad snapshot. Add a terminal restart test that a failure
  resets the state and reports once. Add a tasks test that no
  `reportFeatureError` call is made.

### 7. Shell and push boundaries

- The `ShellBoundary` from commit 3 gets its caught-state test here, alongside
  the boot feature failures.
- `packages/apps/client/src/features.ts` `fail()` calls `reportError` with a
  per-feature key/source and keeps `reportFeatureError` for diagnostics, without
  a second `console.error`. One toast per failed feature.
- `PushClient.receive` and `Runtime.notifyNotification` catch per handler:
  log once per topic, no toast. `parsePushFrame` invalid JSON logs at `warn`
  once per malformed frame shape, not per byte.
- No connection toast; a failed action reports through the normal path.
- Tests: feature-load failure adds one notification and one diagnostics post
  (mock fetch); two failed features produce two keys; a throwing push handler
  does not stop the next handler; a malformed frame is dropped and logged once.

### 8. Docs and status

- Regenerate `docs/css-hooks/` (`bun run docs:css-hooks`) and add the new
  slots to the index, including the shell fallback scenario.
- Add a short section to `docs/loader.md`: `notify`/`reportError`, severity
  defaults, the one-reporter rule, and the single stack.
- Update `docs/architecture.md` with the sentence "error toasts are client-local;
  pushes never carry errors." Keep the glossary's notification/push
  distinction.
- Update this plan's status from "proposed" to "implemented through commit N"
  and record deviations, as other plans do.
- No `@unit` annotation changes are expected; if any are added, run
  `bun run docs:features` and `bun run docs:check`.

## Test strategy summary

| Layer              | Test seam                                                   | What it proves                                                                                                |
| ------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Store              | `createNotificationStore(fakeClock)`                        | Severity defaults, coalescing, first-message rule, oldest-overall eviction, expiry, pause/resume.             |
| Reporter           | spy on `console.error`/`warn`                               | Outer summary, full details, caps, cause chain, one log, one toast, no duplicate.                             |
| Component          | `renderToStaticMarkup` + seeded store                       | Roles, `aria-live`, labels, details button/ARIA, count, action, newest-last order, slots, empty.              |
| tRPC               | `mock.module("@trpc/client")` or a pure failure handler     | `trpcSend` reports, severity options work, `trpcNotify` stays silent.                                         |
| Server             | injectable sink, fake WS client                             | PaneAdeError warn, internal error with stack, no input, REST 400/500, skip/close-after-3 broadcast.           |
| Feature migrations | existing `@pane-ade/ui` mocks plus `reportError` assertions | Each migrated action reports once with its source, keeps inline state where it has one, and no duplicate log. |
| CSS hooks          | `bun run check:css-hooks` after the scenarios               | Every new slot is documented and rendered.                                                                    |

The repo has no RTL/happy-dom dependency today; shell tests render static
markup. Interaction (dismiss, action, Escape, hover/focus pause) is covered at
the store/component boundary as far as static markup allows. Adding a DOM test
runner is deferred, not a hidden assumption.

## Implementation notes

- The `NotificationStack` markup/ARIA test lives in `packages/apps/client`:
  `@pane-ade/ui` has no `react-dom` test dependency, and the client package already
  renders shell components to static markup.
- The TODO in `trpc.ts` remains, rewritten to mark the human approval needed
  before deleting it. The toast hook itself is in place.
- Pause correctness is tested at the store (`pause`/`resume`, including an item
  added while paused). Hover/focus/visibility wiring is component behavior and
  is not covered until a DOM test runner is added.
- `ShellBoundary` is a thin function component over `ErrorBoundary`, which
  gained `title`, `retryLabel` and `onRetry`; no second error-boundary class.
- `runCommand` and the opener wrappers were migrated with the feature actions,
  so command throws and invalid/refused links report through the same path.
- `git.openDiff`, the task run, the editor open, the web open, the terminal
  restart helper and the feature-load path each have a focused test. The
  terminal restart's click wiring itself has no DOM test for the same RTL
  reason; the helper it calls is tested.
- The `NotificationStack` test verifies DOM order oldest→newest and the ARIA
  roles; the shell fallback has a caught-state test; the CSS hook scenarios show
  both.

## Deferred

These are decisions not taken in this pass, not open questions:

- Stable `PaneAdeError` codes and an `errorFormatter`; the message is enough for now.
- RTL/happy-dom and full interaction tests.
- Client-to-server log shipping and request ids.
- A connection banner or disconnect toast.
- A configurable toast position in `pane-ade.json`; custom CSS can move the stack.
- A store-owned retry/undo engine; actions are caller-supplied.
- Success toasts and a real `info` producer.
- Moving feature activation logging from `console.error` to the server logger.
- Push-derived product notifications in a future `features/notifications`.
- Escalating `trpcNotify` failures after N occurrences.
