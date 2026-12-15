# 06: Docs and final gate

**What to build:** The notification mechanism is documented where user-feature authors and theme authors look. The architecture notes that error toasts are client-local and pushes never carry errors. The plan records that it is implemented, with any deviations. The full verification gate is green.

**Blocked by:** 01, 02, 03, 04, 05

**Status:** ready-for-agent

- [ ] `docs/loader.md` documents `notify`/`reportError`, the severity defaults, and the one-reporter rule
- [ ] `docs/architecture.md` states that error toasts are client-local and pushes never carry errors
- [ ] `docs/css-hooks/` is regenerated and includes every toast and shell-fallback slot
- [ ] The plan status is updated to implemented, with deviations recorded
- [ ] `bun run verify` is green
