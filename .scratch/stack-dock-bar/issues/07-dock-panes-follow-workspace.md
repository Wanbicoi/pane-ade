# 07: Dock panes follow the workspace

**What to build:** A pane in the dock gets the active workspace as its context and re-binds when the user switches workspaces. A dock terminal opens in the active workspace's path, and a dock explorer shows the active workspace's files, with containment following the active workspace.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] A dock terminal uses the active workspace path as its working directory for new sessions
- [ ] Switching workspace updates the context of every dock pane
- [ ] File access from a dock pane is contained to the active workspace
- [ ] A test or smoke run switches workspaces with a dock pane open; `bun run verify` is green
