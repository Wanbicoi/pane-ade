# 05: Boot, shell and push failures are contained

**What to build:** A user feature that fails to load at boot shows one toast explaining it, while the built-in fallback keeps running and the diagnostics log keeps the detail. A render crash in the shell shows a full-page fallback with the message and a reload button instead of a blank page. A throwing push handler or malformed push frame is logged once and does not break the other handlers; it does not toast.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Each failed user feature adds one boot toast with a per-feature key and still posts to diagnostics
- [ ] A shell render crash renders a full-page fallback with a reload button; it logs once and does not toast
- [ ] A throwing push handler does not stop the next handler; a malformed frame is dropped and logged once per topic
- [ ] No connection toast is added; a failed action still reports through the normal path
- [ ] Tests cover feature-load failure, the shell fallback, and the push handler; `bun run verify` is green
