# Parallel agents in worktrees

Status: removed, 2026-11-17. The feature described here was deleted: agents no longer spawn
worktrees, git has no worktree operations, and the kernel has no workspace `parentId`,
templates, `createWorkspace` options or workspace status hook. Records decisions and what
shipped, not current behavior.

## Goal

Run several agents in parallel, each isolated in its own git worktree. A
worktree is a workspace: it has its own layout, panes and agents.

## Already true

- Layout and panes are keyed by `workspace_id` (`packages/kernel/layout`).
- Agent records are keyed by `paneId`, and a pane belongs to one workspace, so
  agents are already per-workspace.
- Terminal `cwd` and file containment follow the workspace path.

## Gaps

1. Workspaces are flat (`id`, `path`). Nothing groups a repo's worktrees.
2. The default layout is built inline in first-run bootstrap only. Every later
   workspace starts blank, and there is no way to choose a starting layout.
3. `AgentRecordView` has no workspace field. It is derivable through the pane.
4. Removing a worktree and removing a workspace are not coupled.

## Decisions

- **Grouping (kernel, rule 4):** optional `parentId` on workspaces. The kernel
  stores it and names no product noun. Git gives it the meaning "worktree of".
- **Workspace templates (kernel engine, config-defined):** a workspace starts
  either plain (blank, as today) or from a named template. Templates are data
  in a server config section, for example
  `workspace.templates.<name> = { main: { pane, config }, sidebar: [...] }`.
  The kernel runs a template and names no concrete pane type. `addWorkspace`
  takes an optional template name. No name means plain. The first-run default
  (`FIRST_RUN_LAYOUT`) becomes the built-in template used by bootstrap, and
  config can override or add templates. The spawn-agent flow passes a
  template (for example `agent-worktree`) when it creates the workspace.
- **Worktree ops (`features/git`, rule 1):** create, list and remove, published
  as git's contract.
- **Spawn flow (`features/agents`, rule 2):** the user starts it there and it
  runs server side, so it can undo itself. It calls git's published contract
  to create the worktree, the kernel `createWorkspace` capability to add the
  workspace (grouped under the repository workspace, from a configured
  template, with the main pane's `argv` overridden to the agent command), then
  starts that main pane at once. Terminals otherwise start only when a client
  renders the pane, so an unopened workspace would sit idle. Any failure after
  the worktree exists removes what was created. The dependency on git is
  declared in `FEATURE_DEPENDENCIES`.
- **`createWorkspace` (kernel capability):** like `addWorkspace`, but reports
  the template's main pane so a feature never has to name a pane type. It
  never applies a template to a workspace that already exists, and removes a
  workspace it created but could not set up.
- **Derived workspace id:** an agent belongs to the workspace of its pane. The
  client joins them from the panes it already has, so there is no new column
  and no server field.
- **Workspace status hook:** the shell cannot name agents, so features
  contribute `workspaceStatus` hooks (mirroring `paneStatus`) and the workspace
  list and top bar render whatever they report.
- **Discard is explicit and ordered:** git removes the worktree first and
  refuses a dirty or locked one unless forced, so uncommitted work is never
  lost silently. Only then are the workspace, its panes and PTYs removed. The
  branch is deleted only when fully merged. Discarding a worktree that is
  already gone just removes the workspace, so a failed discard can be
  repeated. Removing a workspace never deletes a git worktree silently.
- **Metadata:** worktrees stay discoverable from `git worktree list`. Branch
  and path are not duplicated in agent records.
- **Location and setup:** a configurable worktree directory. An optional
  per-repo setup command runs after creation, for example `bun install`
  (worktrees do not share `node_modules`).
- **Without the git feature**, spawn fails with a clear message. A fallback
  to the current workspace is not built.

## UX gap: switching workspaces

Keyboard switching already works from any layout: `<leader> n` and
`<leader> b` (`workspace.next`, `workspace.prev`) and `<leader> 1` to `9`
(`workspace.activateSlot`), bound in
`packages/apps/composition/src/shared/kernel/keymap.ts`. Pointer switching
needs the topbar workspaces widget (a dropdown, removable via config) or a
workspaces list pane (only if the layout has one). A new worktree workspace
starts empty, so it has no list pane. With many parallel worktrees, number
slots and a flat dropdown scale poorly and hide which agent is blocked.

Decision: no new key engine. Improve discovery and scale.

- Command palette entry "Go to workspace" (fuzzy match on name and branch).
- The topbar widget groups by `parentId` and shows a per-workspace agent
  status dot (working, blocked), fed by the derived `workspaceId` on agent
  records.
- Slots follow the nested order, so `<leader> 1` to `9` stay predictable.

## Milestones

1. **M1, kernel and shell (done):** `parentId` on workspaces, config-defined
   workspace templates (plain or named), nested rendering in the list and the
   topbar widget, slots and next/prev in nested order, and a `~` workspaces
   scope in search with a "Go to workspace" command (`<leader> g`).
2. **M2, git (done):** `listWorktrees`, `addWorktree` and `removeWorktree` in
   the published contract, the `git` config section (`worktreeDir`,
   `branchPrefix`), and the `git.worktrees`, `git.addWorktree` and
   `git.removeWorktree` procedures.
3. **M3a, agents server (done):** `agents.spawn` and `agents.discard`, the
   `agents` config section (`template`, `command`), a built-in `agent`
   template, and the kernel `createWorkspace` capability.
4. **M3b, agents UI (done):** a spawn form and per-worktree discard in the
   agents pane (a refused discard shows git's reason and offers "discard
   anyway"), and a workspace status hook the shell reads, so the workspace
   list and top bar show each workspace's agents and a repository row rolls up
   its parallel agents ("1 blocked", "1 agent"). The agent-to-workspace join
   is done on the client from the panes it already holds, so no server field
   was added.

## Not built

- A per-repo setup command after creation, for example `bun install`
  (worktrees do not share `node_modules`).
- The "worktree of" label beyond nesting under the parent.
- Running "Go to workspace" from inside search closes search again, because
  search closes itself after any command it runs.

## Open

- Decided: nested list (flat list with a branch badge rejected).
- One agent per worktree for now. Batch fan-out of one prompt to N worktrees
  is a later milestone.
- Finish flow (review then merge, versus manual) is undecided.
