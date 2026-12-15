# 16: Ownership and product nouns out of the kernel

**What to build:** Each table is written only by its owner and the kernel names no product features. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 03

**Status:** done

**Audit (2026-11-16, HEAD 9bd9a4a; closed by commits 76501b6..dd0c60e, merged):** `WorkspaceService.ensureDockScopeIn` owns the dock scope row and `DockService` takes a `DockScopeOwner` port, inside the existing transaction. Kernel badge variants are generic tones with the agent mapping in `features/agents`. Dock comments no longer name the bar. A new `upgrade.test.ts` creates an older on-disk database and runs the real composed migration set.

- [x] Layout no longer writes the workspaces table; workspace owns that change
- [x] Kernel UI badge variants are generic, not agent states
- [x] The kernel dock migration no longer names the bar pane
- [x] Existing databases still upgrade (check with an old-schema database)
- [x] `bun run verify` passes
