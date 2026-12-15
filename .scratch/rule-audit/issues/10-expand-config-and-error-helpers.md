# 10: Expand: parse pane config and narrow caught errors once

**What to build:** Shared helpers let features parse untrusted pane config with a schema and read a caught error safely. The editor feature is migrated end to end as the tracer. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 07

**Status:** done

**Audit (2026-11-16, HEAD d8d97c9):** Closed by commit "feat(sdk): parse pane config and read caught errors once". `parsePaneConfig` and `errorMessage` are exported from `@pane-ade/core` and `@pane-ade/sdk`; the editor uses both and has no conversion casts or typed catch annotations left. Both helpers have tests.

- [x] Helper to parse pane config with a schema, exported for features
- [x] Helper to turn an unknown caught value into a message with cause
- [x] Editor uses both and has no conversion casts left
- [x] Tests for both helpers
- [x] `bun run verify` passes
