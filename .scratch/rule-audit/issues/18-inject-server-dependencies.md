# 18: Inject dependencies on the server side

**What to build:** Server and composition take their dependencies as arguments instead of module-level globals and process-wide state. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 04

**Status:** done

**Audit (2026-11-16, HEAD 4263b45; finished by commits 5392f7a..7c1cd17, merged):** Catalog, server manifests and `Application` are created per boot and passed explicitly; tests boot two independent stacks without resets. The clock is injected into layout, workspace, terminal, agents, market and the supervisor crash window. A `CommandRunner` capability is injected into market git, config-folder/scaffold, the supervisor and the PTY spawn, with fake-runner tests; the terminal env is explicit. `tasks` still spawns directly but owns no module-level state.

- [x] No process-wide mutable catalog or application cache
- [x] Tests no longer need a manual reset after each test
- [x] Clock, shell and environment are injectable where they affect behavior
- [x] `bun run verify` passes
