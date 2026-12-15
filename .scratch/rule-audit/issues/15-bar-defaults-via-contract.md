# 15: Bar defaults without hard-coded command ids

**What to build:** The bar's default entries no longer name commands owned by other features. Design decision needed first: how features publish their default bar entries (published contract or registration), kept in line with docs/placement.md. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 07

**Status:** done

**Audit (2026-11-16, HEAD d8d97c9; closed by commit 6f5f6e2):** `CommandMeta` carries a `bar` placement, features tag their own commands, and the bar composes defaults from the runtime command registry; no feature command id remains in the bar. The decision (registry over a generated union) is recorded in docs/placement.md, docs/loader.md, README and architecture. Tests cover feature removal, empty menus and unknown commands.

- [x] Default bar is assembled from what installed features publish
- [x] Removing a feature removes its default bar button without editing the bar
- [x] Decision recorded in docs
- [x] `bun run verify` passes
