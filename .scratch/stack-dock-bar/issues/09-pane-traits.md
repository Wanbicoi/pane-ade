# 09: Pane traits

**What to build:** Pane types can declare traits that change how a stack or dock treats them: headerless (no tab header), fixed size fit (sized to content, not resizable), and not closable. Stacks and docks honor the traits with no code that names a specific pane type. A pane type from a user feature can use the same traits.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Each trait is declared in the pane type definition and validated
- [ ] A headerless pane renders without a header, including in a one-tab stack
- [ ] A fixed-size pane gets its natural size and no resize handle
- [ ] A non-closable pane has no close control and rejects the close command
- [ ] A test pane type exercises all three traits without a bar existing; `bun run verify` is green
- [ ] The user-features docs describe the traits
