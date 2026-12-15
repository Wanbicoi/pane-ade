# 08: Move panes between workspace and dock

**What to build:** Dock sides are drop zones. Dragging a pane or tab into a dock side moves it there, so it persists across workspace switches. Dragging out of the dock into a workspace stack works too, and so does moving between dock sides. Empty sides appear as drop targets while a drag is in progress.

**Blocked by:** 04, 05

**Status:** ready-for-agent

- [ ] Dropping a workspace pane on a dock side moves it into that side's stack
- [ ] Dropping a dock pane on a workspace stack moves it into the workspace
- [ ] Moving between dock sides works
- [ ] Empty sides show as targets only while dragging
- [ ] The pane's scope change is visible to the user (it persists across workspaces after the move)
- [ ] Drop-zone tests cover dock targets; `bun run verify` is green
