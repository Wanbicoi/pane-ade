# 05: No silent wrong answers in terminal, search and media

**What to build:** Failure and partial results are reported as such. May bump the search or terminal contract (version bump plus `codegen:registry`). Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** None (can start immediately)

**Status:** done

**Audit (2026-11-16, HEAD ca41ae5; closed by commit 5ec9e7e):** A missing or deleted terminal cwd now throws instead of using the server cwd (`terminal` contract 2.0 → 3.0, cwd required at start). Unparseable session info reports not-running. Search text returns `{ matches, partial }` and the pane marks partial results (`search` contract 1.0 → 2.0). Media and file routes return 403 for EACCES/EPERM and 404 for ENOENT. Each case has a test.

- [x] A missing terminal cwd is an error, not a fallback to the server cwd
- [x] Unparseable session info is not reported as running
- [x] A timed-out search is marked partial
- [x] Permission errors on media are not reported as not found
- [x] Tests cover each case
- [x] `bun run verify` passes
