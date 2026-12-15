# 07: Kernel service and SDK contract tightening

**What to build:** The SDK and kernel service contract have one source of truth and honest shapes. Breaking changes are fine (no users yet); bump the contract version and run `bun run codegen:registry`. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 01

**Status:** done

**Audit (2026-11-16, HEAD 424cb08; closed by commit 88eeffd, merged):** `startPane`/`restartPane` results are zod schemas with derived types shared by the contract, `KernelService` and `TrpcApp`; absence is `undefined` internally (wire stays `null`); `SearchContext` is readonly and `ConformanceResult` a discriminated union; SDK services throw coded `PaneAdeError`s; kernel contract bumped to 2.0 and docs updated. The module→feature vocabulary rename remains issue 01.

- [x] Kernel validators and types derive from one definition; `startPane` and `restartPane` return typed results
- [x] Absence is `undefined`, not `null`, in SDK hooks and runtime results
- [x] Search context is readonly; conformance result is a discriminated union
- [x] SDK services throw `PaneAdeError`
- [x] Example config, README and `docs/` updated
- [x] `bun run verify` passes
