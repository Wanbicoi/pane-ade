# 03: Layout and workspace writes are atomic

**What to build:** A failure part-way through a pane, layout or workspace change never leaves inconsistent state. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** None (can start immediately)

**Status:** done

**Audit (2026-11-16, HEAD 424cb08; closed by commits 310cfd8..bb6c5c0, merged; corrupt-layout surfacing added by 52eec561):** `@pane-ade/db` has a transaction executor and `@pane-ade/layout` a workspace-operation runner: one workspace-scoped lock, one transaction per operation, services take the `trx` handle, cross-scope transfers are sorted, notifications flush after commit. Corrupt layout and dock records are validated and throw; the snapshot and `state.layout` push carry `layoutError { workspaceId, message }`, the shell shows a `layout-error` banner with a "Reset layout" action wired to `layout.reset` → `LayoutService.resetLayout`, and the error clears on the next push. Removing the dock scope is rejected. Failure-injection tests cover each operation; the atomicity test asserts the error is surfaced, not omitted.

- [x] Multi-statement pane/layout/workspace writes run in a transaction and under the workspace lock, including pane reassignment
- [x] A corrupt stored layout is surfaced as an error, never silently overwritten
- [x] Removing the hidden dock scope is rejected
- [x] Tests inject a failure mid-write and assert nothing partial remains
- [x] `bun run verify` passes
