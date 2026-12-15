# 09: Feature contracts derive types from their schemas

**What to build:** Git, explorer, search, tasks and terminal export types inferred from their zod schemas. No wire change expected; if schemas differ, reconcile and bump. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 07

**Status:** done

**Audit (2026-11-16, HEAD 9bd9a4a; finished by commit 948eaea, merged):** Git has one `fileDiffSchema` and inferred types; terminal event payloads are declared once; explorer `listing.ts` schemas are the source (no `z.ZodType` shims) and the router uses git's `gitChangesSchema`; search `FileHit` derives from the SDK schema. Contracts bumped (git 1.2, search 2.2) and the lock regenerated.

- [x] Git has one diff schema used by wire, router and client
- [x] Terminal declares each notification once
- [x] `contracts.lock.json` regenerated if any shape changed
- [x] `bun run verify` passes
