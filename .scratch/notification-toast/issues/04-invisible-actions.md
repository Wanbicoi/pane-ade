# 04: Invisible user actions report

**What to build:** The user actions that currently fail only in the console or a diagnostics file now show a toast: running a task, opening a link in a web pane, opening a diff, opening a file in the editor, and restarting a terminal. The old duplicate console logs are removed, a failed terminal restart returns the pane to its exited state instead of leaving it "starting", and task-run failures no longer post to the feature diagnostics log.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] A failed task run shows one toast and makes no diagnostics post
- [ ] A failed web link, diff, or editor file open shows one toast; the old direct `console.error` is gone
- [ ] A failed terminal restart shows one toast and returns the pane to "exited"
- [ ] Each migrated action has a focused test and the existing `@pane-ade/ui` mocks include the reporter
- [ ] `bun run verify` is green
