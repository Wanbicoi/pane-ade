# 04: Tab drag

**What to build:** Tabs are draggable. A user can reorder tabs within a header, move a tab to another stack by dropping it on that stack's header, and drop a tab on a stack's edge zone to split the stack and place the tab in the new half. This reuses the existing drop-zone mechanism, now targeting stacks.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Reordering by drag changes the tab order and persists
- [ ] Dropping on another stack's header moves the tab there
- [ ] Dropping on an edge zone splits the stack in that direction
- [ ] The source stack is removed and its split collapses when its last tab leaves
- [ ] Drop-zone tests cover the new targets; `bun run verify` is green
