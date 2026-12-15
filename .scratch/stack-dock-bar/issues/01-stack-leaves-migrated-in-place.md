# 01: Stack leaves, migrated in place

**What to build:** The workspace layout tree becomes splits whose leaves are always stacks. A lone pane is a one-tab stack. A database migration wraps every stored pane leaf in a one-tab stack, in place and respecting the unordered-migrations setting. The client renders a stack with a header on top, and every existing behavior (split, close, resize, drag, floating, maximize) works as before. This is the prefactor the rest of the plan builds on.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] The layout schema and tree operations treat stack as the only leaf; a pane cannot sit directly in a split
- [ ] The migration converts existing stored layouts without losing any workspace arrangement
- [ ] Closing the only tab of a stack collapses its split, as closing a pane does today
- [ ] The client renders each stack; a one-tab stack's pane header serves as its header, and a tab strip appears once a stack holds more than one pane (a separate stack header arrives with ticket 02)
- [ ] Existing layout and drop-zone tests are updated and pass; `bun run verify` is green
- [ ] `@unit` annotations, the features tree and CSS hook scenarios cover the new slots
