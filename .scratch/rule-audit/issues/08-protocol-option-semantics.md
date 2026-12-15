# 08: Protocol option semantics

**What to build:** Each optional field means one thing on the wire and in storage. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 03

**Status:** done

**Audit (2026-11-16, HEAD 8f2f067; closed by commits a55ccb2..336718f, merged):** Pane title updates use `PaneTitlePatch` (`keep | clear | { set }`); dock seeding uses `adopt: "off" | "any" | { workspaceId }`; collapsed state is `collapsed: true` or absent, with a stored `false` normalized and healed on load. Protocol/layout/router tests cover keep/set/clear, all adoption modes and the stored collapse shape.

- [x] Pane title update expresses keep, set and clear unambiguously
- [x] Dock seed adoption option has distinct meanings expressed distinctly
- [x] Dock collapsed state is stored one way
- [x] Protocol tests updated
- [x] `bun run verify` passes
