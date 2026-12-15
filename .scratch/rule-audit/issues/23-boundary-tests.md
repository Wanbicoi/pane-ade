# 23: Boundary tests: cli, ws, security, rest, static, file index

**What to build:** The untested server edges have tests that assert behavior. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 02, 04, 05

**Status:** done

**Audit (2026-11-16, HEAD 4263b45; closed by commits 189ce50..72bd7f3, merged):** Added WebSocket (config/snapshot order, broadcast, failure), REST (health/CSS/dispatch/404/error mapping), static (SPA fallback, missing build, traversal), state-sync/live-sync (revision ordering, projection failures), file-index (clock TTL, invalidate, eviction, clamp) and router clamp tests, CLI flag/error tests, and terminal scrollback/coalescing/restart-timeout tests. Security was already covered by issue 05.

- [x] CLI commands, websocket, REST, static handler, state sync and file index (TTL, eviction, clamp) covered
- [x] Terminal scrollback and restart logic covered
- [x] `bun run verify` passes
