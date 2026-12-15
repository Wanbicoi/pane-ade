# 13: Migrate casts and caught-error typing: kernel, apps, scripts

**What to build:** Replace casts on wire, JSON, package files and caught errors with parsers and helpers. Includes the loader supervisor and host entry, the client, and `scripts/live`. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 10

**Status:** done

**Audit (2026-11-16, HEAD 9bd9a4a; finished by commits 71eb464..a7121cf, merged):** Wire and file payloads use schemas (loader child protocol, package files, market lock/manifests, settings), caught errors use `errorMessage`, and the smoke script has no `any` or error casts. The cast gate baseline shrank from 94 to 43. The 10 remaining casts in this scope are documented `TS-04` exceptions with exit conditions (generic config accessors, dynamic module imports, tRPC transport).

- [x] Wire and file payloads are parsed with schemas
- [x] No `any` or error casts remain in the smoke script
- [x] Behavior unchanged; existing tests pass
- [x] `bun run verify` passes
