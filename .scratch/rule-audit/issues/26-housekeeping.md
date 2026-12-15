# 26: Housekeeping

**What to build:** Small mechanical fixes that need no decision. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** None (can start immediately)

**Status:** done

**Audit (2026-11-16, HEAD 4263b45; finished by commits 4c0450f..5a77614, merged):** Client dependencies are correct; script walk/format/spawn helpers are shared; the feature tree includes every feature including bar; router factories, server handlers, `createFeatureStore` and all feature client components have return types; `EntryView`'s unused props are gone and search scoring/limits are named. The stale bar cdoc annotations were repaired so the bar root could be generated.

- [x] Dependencies declared correctly in the client; unused ones removed
- [x] Duplicate script helpers (directory walk, format, spawn) shared
- [x] Feature-tree roots include every feature and docs regenerated
- [x] Missing return types, dead code, unused props and magic numbers addressed
- [x] `bun run verify` passes
