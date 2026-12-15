# 06: Suspected bugs reproduced and fixed in the real app

**What to build:** Each suspected bug is reproduced first (use the `ui` skill for browser ones), then fixed or dropped with a note. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** None (can start immediately)

**Status:** done

**Audit (2026-11-16, HEAD 424cb08; closed by commits a6d19b8..bcd5b85, merged):** All six are fixed with regression tests: the editor load no longer marks a file dirty, scoped keybindings resolve dock panes, the terminal migration uses one key and duplicate keys are rejected, no RPC reply is sent after cancel, concurrent restarts coalesce, and disposal runs every disposable and throws an aggregate. The editor fix was verified with a headless test rather than a browser smoke test.

- [x] Opening a file does not mark the editor dirty
- [x] Scoped keybindings match a focused dock pane
- [x] The terminal migration is registered under one key
- [x] No reply is sent after an RPC cancel
- [x] A concurrent restart does not orphan a waiter
- [x] Disposing a store continues after one disposable throws
- [x] Each fixed bug has a regression test
- [x] `bun run verify` passes
