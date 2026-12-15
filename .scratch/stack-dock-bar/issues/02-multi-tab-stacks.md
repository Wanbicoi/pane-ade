# 02: Multi-tab stacks

**What to build:** A stack can hold several panes as tabs. A user can add a pane as a tab, switch the active tab, and close tabs. Closing the last tab removes the stack and its split collapses; with no stacks left, the empty-workspace hint shows. Commands and keybindings cover next tab, previous tab, move tab and close tab, and appear in the palette.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Adding a pane to an existing stack creates a tab and activates it
- [ ] The active tab of each stack persists across reloads
- [ ] Closing the last tab removes the stack and collapses the split
- [ ] Next, previous, move and close tab commands exist with default keybindings and palette entries
- [ ] Tests cover the tree operations and the commands; `bun run verify` is green
