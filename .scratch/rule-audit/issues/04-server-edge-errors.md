# 04: Server-edge error semantics

**What to build:** Users and clients see the right kind of error: expected failures are reported plainly, bugs are not disguised. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** None (can start immediately)

**Status:** done

**Audit (2026-11-16, HEAD 8f2f067; closed by commits 61b38c6..3e58c9e, merged):** `httpErrorReply` maps `PaneAdeError` to 400 with its message and unknown throws to a generic 500 with the cause logged; both the REST and feature-server edges use it. CLI/scaffold user errors are `PaneAdeError` and print without a stack; `--count`/STRESS_RUNS/BENCH_LINES are validated; duplicate migration keys already throw from issue 06. Tests cover both HTTP paths, CLI output and numeric inputs.

- [x] HTTP edge separates expected errors (4xx) from bugs (5xx, message not exposed)
- [x] CLI user errors are `PaneAdeError` and print without a stack trace
- [x] Bad numeric flags and env values fail with a clear message
- [x] A duplicate feature migration key throws instead of overwriting
- [x] `bun run verify` passes
