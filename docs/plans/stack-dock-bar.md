# Stack, dock and bar layout

Status: implemented, 2026-11-14 (tickets 01 to 11 on branch `worktree-stack-layout`). Records decisions, not current behavior.

## Goal

Replace the fixed topbar and the edgy edge bars with three composable pieces: a
workspace layout of splits and tabbed stacks, a persistent dock around it, and a
`bar` pane type that lives in the dock.

## Decisions

### Workspace layout (per workspace, swaps on workspace switch)

- The tree is `split` nodes whose leaves are always `stack` nodes. A lone pane
  is a one-tab stack.
- A stack has a header position `t|b|l|r`. A global config key sets the default
  for new stacks; each stack can store its own override.
- A stack shows its tab strip when it holds several panes. A one-pane stack shows
  its single tab only when `layout.stack.showSingleTab` is true (default false);
  a stack whose active pane is headerless (the bar) never has one.
- Tabs: reorder by drag; drag a tab to split a stack or move it to another
  stack; commands and keybindings for next, previous, move and close tab.
- Closing a stack's last tab removes the stack and its split collapses. With no
  stacks left, the empty-workspace hint shows.
- Floating panes are unchanged: per-workspace overlays outside tree and dock.
- Maximize fills the workspace area only; the dock stays visible.

### Dock (replaces edgy, persists across workspace switches)

- `layout.dock` is an ordered array `[{ side, panes: [pane type, ...] }]` with
  sides `top|bottom|left|right`.
- Order is corner priority: the first side listed spans the full length.
  Default order: top, bottom, left, right.
- One stack per side, with the same global header default and per-stack
  override as workspace stacks.
- Config seeds the dock once on first run. A global server-side runtime record
  then owns membership, sizes and collapse state. A reset command re-seeds from
  config.
- Dock panes follow the active workspace as their context and re-bind on switch.
- A side with no panes renders nothing but keeps its priority slot, and shows as
  a drop target while dragging.
- Panes drag between a workspace stack and a dock, and between dock sides.
- Each side collapses to a thin strip that expands on click. A command and
  palette entry toggle every side. Panes with the headerless fixed-size trait
  cannot be collapsed.

### Bar

- `bar` is an ordinary pane type holding the old topbar widgets. Its config is
  the `{ left, center, right }` shape; the widget registry carries over.
- Chrome comes from pane-type traits: `headerless`, `fixedSize: fit`,
  `closable: false`. The layout has no special case for `bar`.
- With no `bar` pane in any dock, a built-in fallback bar renders. The leader
  key and palette keep working regardless.

### Migration

- `layout.edgy` and `ui.topbar` are replaced outright, with no shim. A config
  using the old keys gets an error naming the new ones.
- A DB migration wraps every stored pane leaf in a one-tab stack and moves
  panes the old edgy routing sent to a bar into the dock. It migrates in place
  and respects the unordered-migrations setting.

## Phases

Each phase runs in a worktree, commits on its own, and ends green on
`bun run verify`.

1. Stack and split model, header position, tab interactions, DB migration.
2. Dock replaces edgy: four sides, priority order, runtime record, collapse,
   drag between workspace and dock.
3. `bar` pane replaces the topbar, with the fallback bar and config migration.

Each phase also updates `@unit` annotations and `docs/features-tree.md`, the CSS
hooks scenarios and docs for new slots, `docs/placement.md` and
`docs/architecture.md`, and `contracts.lock.json` if a contract changes.
Existing TODO comments (edgy ordering and collapse, the custom edgy parse) are
resolved by the phase that replaces the code, not deleted beforehand.

## Deviations from the plan

- The old edgy routing lived only in the `layout.edgy` config key, which no longer
  parses, so no migration can know which panes it meant. Instead the first seed at
  startup adopts an existing tiled pane of each seed's type (preferring the active
  workspace) when the seed has no config of its own, which is what edgy did by
  type. A reset never adopts. Other panes stay ordinary workspace panes.
- Dock panes live in the pane table under a reserved hidden scope row, because
  the pane table references workspaces; the dock record has its own table.
- A seed entry whose pane type is not registered is skipped with a startup
  warning, since seeding happens once.
- A dock pane that ends up in no stack (a move that failed halfway) is adopted
  by the first side with a stack the next time the record is read.
- A database whose dock was seeded before a `bar` existed (an empty dock) is
  reseeded by migration 0010; a dock holding any pane is left alone, and the
  fallback bar covers any other bar-less dock.
- A fixed-size pane (the bar) cannot hold tabs, so `pane.addTab` refuses beside it.

## Open items

None from the design review. Details such as the exact trait names and the
runtime record schema are left to phase 1 and 2 implementation.
