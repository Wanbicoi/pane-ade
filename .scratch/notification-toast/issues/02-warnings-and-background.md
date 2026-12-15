# 02: Warnings, pause and background health

**What to build:** Warnings and informational notifications have their own lifetimes and do not steal the sticky error treatment. Timed toasts pause while the pointer or focus is inside the stack, and while the tab is hidden, then resume with their remaining time. Background refreshes that leave a list stale — terminal list, agents list, all panes, explorer watch — report as deduped warnings. Callers can choose severity and a coalescing key for fire-and-forget mutations.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `warning` toasts use `role="status"`, last 6 seconds, and `info` uses 4 seconds; errors stay sticky
- [ ] Timed toasts pause on hover/focus and on `visibilitychange`, and a toast added while paused gets its full time on resume
- [ ] `trpcSend` accepts `{ severity, key }`; `explorer.watch` reports warnings
- [ ] Terminal list, agents refresh, and `useAllPanes` report deduped warnings instead of staying silent
- [ ] `trpcNotify` remains silent; no warning per keystroke
- [ ] Store and component tests cover lifetimes, pause/resume, and the post-dismissal rate limit; `bun run verify` is green
