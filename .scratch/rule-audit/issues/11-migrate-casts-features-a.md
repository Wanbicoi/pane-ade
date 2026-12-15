# 11: Migrate casts and caught-error typing: editor, git, explorer, agents, bar

**What to build:** Replace conversion casts and `(e as Error)` with the shared helpers. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 10

**Status:** done

**Audit (2026-11-16, HEAD d8d97c9; closed by commit 95e1746):** Editor and bar were already migrated. Git, explorer and agents now parse pane/config values and caught errors with `parsePaneConfig`/`errorMessage` and guards; agents rows are schema-parsed. Remaining `as` sites are CSS custom properties, conformance reflection and test-only casts, outside this issue's categories.

- [x] No conversion casts on pane config, config sections or caught errors in these features
- [x] Behavior unchanged; existing tests pass
- [x] `bun run verify` passes
