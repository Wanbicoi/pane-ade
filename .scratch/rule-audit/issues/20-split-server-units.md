# 20: Split the oversized server units

**What to build:** Break the feature supervisor, service composition, market module, terminal manager and layout service into single-responsibility parts with no behavior change. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 03, 05, 18

**Status:** done

**Audit (2026-11-16, HEAD 4263b45; closed by commits 3b5b309..a0569db, merged):** `createServices` is split into database/providers/features/contributions/assembly; the supervisor into types/lifecycle/crash-window/service-gateway/provider-subscriptions/child/feature-supervisor; the market into git/index/inspect/lock/install; and the terminal start into session/session-starter. Layout was already split. Existing tests pass and new pure parts have tests. One commit in this issue, `a0569db`, is a behaviour fix (activation pane-close hooks were being dropped by the split); it is recorded here rather than presented as a pure refactor.

- [x] No function in these units exceeds about 50 lines or mixes responsibilities
- [x] Existing tests pass unchanged, plus tests for any newly separable part
- [x] `bun run verify` passes
