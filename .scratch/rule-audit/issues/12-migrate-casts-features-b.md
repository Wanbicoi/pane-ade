# 12: Migrate casts and caught-error typing: media, search, web, terminal, tasks

**What to build:** Replace conversion casts and `(e as Error)` with the shared helpers. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 10

**Status:** done

**Audit (2026-11-16, HEAD d8d97c9; closed by commit cf5d039):** Media, web, terminal and tasks pane configs and caught errors use `parsePaneConfig`/`errorMessage`; search parses its config section; terminal lost the `db as TerminalDb` and `state as AgentState` casts. Remaining reflection casts in conformance suites are outside this issue's categories.

- [x] No conversion casts on pane config, wire payloads or caught errors in these features
- [x] Behavior unchanged; existing tests pass
- [x] `bun run verify` passes
