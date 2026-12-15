# 25: Test hygiene

**What to build:** Tests are deterministic and each has one reason to fail. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** None (can start immediately)

**Status:** done

**Audit (2026-11-16, HEAD 3566c18; closed by commits 5fe1c5c..ce6f244, merged):** Real sleeps/clock polling are gone from the watch, explorer, loader, PTY and conformance tests; timers are injected or waits are event-driven (only failure deadlines remain). The hard-coded feature/migration/namespace/service lists are replaced by uniqueness and behavior assertions. Spawn/discard and event/resync tests are split, and the global store, search state, client runtimes and fake `document` are reset between tests.

- [x] No real sleeps or real-clock polling in tests and conformance suites
- [x] Change-detector tests (hard-coded feature, migration and namespace lists) replaced by behavior assertions
- [x] Multi-scenario tests split; shared mutable state reset in a fixture
- [x] `bun run verify` passes
