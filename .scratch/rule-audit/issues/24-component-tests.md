# 24: Component tests with Testing Library

**What to build:** Pane components are tested through roles and labels. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 21, 22

**Status:** done

**Audit (2026-11-16, HEAD 4263b45; closed by commits 7d7115f..e8508fa, merged):** Added `@testing-library/react`/`user-event`/`dom` and a happy-dom preload that restores Bun's server globals. A `@pane-ade/ui/test-support` runtime with a fake tRPC client drives panes through `ClientProvider`. 50 role/label tests cover explorer keyboard nav, editor, markdown, diff, agents discard, search, tasks, terminal list, media and web.

- [x] Explorer keyboard navigation, editor, markdown, diff, agents (discard flow), search, tasks, terminal list, media and web covered
- [x] `bun run verify` passes
