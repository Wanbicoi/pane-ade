# 14: Contract: gate against new conversion casts and untyped caught errors

**What to build:** A check fails the build on a new conversion cast or `(e as Error)`, so the cleanup stays done. Prefer a lint rule; else a `check:*` script. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 11, 12, 13

**Status:** done

**Audit (2026-11-16, HEAD 3566c18; finished by commit c824956, merged):** `scripts/check/casts.ts` runs in `verify` and fails on a new `as` assertion or typed caught error unless it carries a `// rules: TS-04 exception — …; remove when …` comment. The baseline is now empty: 40 of the 43 entries were removed with parsers/guards. The tree keeps 20 documented TS-04 exception sites (11 in packages, 9 in scripts), each with an exit condition; 3 were added by this cleanup (heterogeneous service registry, fixture-less conformance suite, contract-driven remote-service Proxy), the rest came from the cast migrations.

- [x] Gate runs in `bun run verify`
- [x] Documented exceptions (with exit condition) are the only allowed escapes
- [x] Baseline is empty
- [x] `bun run verify` passes
