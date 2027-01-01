# Layout: stacks, the dock and the bar

Part of [Architecture overview](../architecture.md). Read when you change stacks, the dock, tabs or the bar.

## Layout: stacks, the dock and the bar

A workspace's layout is a tree of `split` nodes whose leaves are always
`stack` nodes, and every child of a split is a stack: a split inside a split rides in a stack of
its own as that stack's only layout tab, so it is a **tab group** with its own strip, grip and close
(the UI says tab group, the code `stack`). Groups of one direction are never merged. A stack holds one or more **tabs**: a tab is a pane (`{ pane }`)
or a nested layout (`{ id, layout }`, a split of stacks shown as one tab), so
layouts nest to any depth (`MAX_DEPTH` counts splits and layout tabs together).
`active` is the key of the shown tab (a pane id, or a layout tab's own id); a
layout tab holding one lone pane settles back into a pane tab, and the tree
operations (`tree.ts`) recurse into layout tabs: activating a nested pane also
brings every layout tab around it forward, and `stackHolding` returns the
innermost stack. A layout tab has no pane to drag or drop on. Dropping on the
ring of a pane in a multi-tab stack (`in-left`, `in-right`, `in-top`, `in-bottom`),
the middle (`in-center`) nests the pane as a tab inside the target's tab (a layout tab holding one stack of both),
dropping on the middle of a pane tab (`nest` zone) or `stack.nest` turns that tab
into a layout tab holding both panes side by side, and `stack.unnest` flattens the innermost
layout tab around the focused pane. `tab.next` and `tab.prev` step, and `tab.moveNext` and
`tab.movePrev` move, the nearest strip's tab around the focused pane that has a second tab
(`steppableStack`), so a pane in a split tab steps or moves the layout tab holding it (`pane.moveTab`
takes the layout tab's id as `layoutTabId`). A click on a fit-size pane (the bar) does not take the work focus (`lastWorkFocusId`), so a command run from the bar's buttons still acts on the pane before it. A tab's name is optional and stored in the layout tree
on its own entry: `title` on a pane tab (`tab.rename`), `title` on a layout tab
(`tab.renameLayout`, else its panes' titles joined), and `workspace.rename` for a workspace.
A pane has no name of its own. A pane tab without a name follows its pane, so a pane is
named the same in its header, its tab, its relations and the phone's lists (`usePaneTitle`):
the title a pane header hook sets from live state (an agent chat's session title, the
explorer's workspace), else the pane type's `title(pane)`. Renaming a tab never renames its
pane. Code that is not a component, such as search or a selection's citation, reads
`paneTitle`, which skips the header hooks. Each command asks through a free-text
`workbench.pick` (`kind: "name"`) that suggests the derived name; keeping it
clears the stored one. An edge zone splits the stack, and
an inner zone in a one-tab stack is a plain split. A layout tab named by `targetTabId` takes the tab zones,
the plain edges (beside the stack that holds it) and the `in-` zones (a new group at that edge of the layout's own split);
`surfaceEdge` lands an edge around the whole tree of the target's surface, and `wholeStack` moves every tab of the
stack that holds the moved tab, so a group keeps its strip. An optional `header` (`top|bottom|left|right`) overrides the
`layout.stack.header` default. A lone pane is a one-tab stack. A stack of
several tabs always shows its strip; a one-tab stack shows it only when `layout.stack.showSingleTab` is true
(default false; the `stack.toggleSingleTab` command flips it until reload, in the store, never saved) and the
stack sits in a split or is the group around a split layout; a lone pane with nothing beside it never does, and a
headerless pane such as the bar never does. Each tab has its own `x` beside it (`stack-tab-close`) that closes that tab with every pane it
holds, layout tabs included; it shows only while the tab holds a closable pane, and middle-clicking a tab
does the same. The strip's end `x` closes the whole group, every tab and nested layout, with no
confirm; a pane header's close button closes that pane. The tree and the
tab operations live in `@pane-ade/layout` (`tree.ts`); a stack is a valid tree root,
so the same operations drive every surface. A **surface** is an area that holds a layout tree: a
workspace's own (kind `workspace`, its id is the workspace id), one side of the dock (kind
`dock`, id `dock:<side>`) or a floating window (kind `float`, id `f_<random>`). `SurfaceService` (`packages/kernel/layout/src/surface.ts`) reads and
edits every surface, so no caller picks a service by kind. Every write of a tree goes through
`normalizeLayoutTree`: a split with one child collapses, a split inside a split is wrapped into a stack of its
own (`stack[layoutTab(split)]`), a layout tab of one lone pane settles into a pane tab, and a pane the surface does
not hold throws. `MAX_DEPTH` counts splits and layout tabs together, so a wrapped split costs two levels. Migration
`0019` wraps the stored splits in splits the same way.

**A tree is rows.** The tree of a surface is stored as rows of `surface_nodes`, not as JSON: a row
is a `split` (with `dir`), a `stack` (with `header` and `active_id`, the shown tab's row), a
`pane-tab` or a `layout-tab` (with `title`), under a `parent_id` at a `position`. The assembled
`LayoutNode` and the wire format are unchanged; the row ids are the database's own. The id of a pane
tab is its pane's id and the id of a layout tab is its tab id, so a tab key (a pane id or a layout
tab id) names its row. The database keeps what code once kept in agreement: `UNIQUE(pane_id)` and
the primary key refuse a tab key held twice, in one tree or across surfaces; the composite foreign
key `(pane_id, surface_id)` to `panes(id, surface_id)` (deferred to commit) refuses a tab on a
surface other than its pane's owner, so a pane moved to another surface without its tab moved
fails when the transaction commits; `(parent_id, surface_id)` keeps a child on its parent's
surface; a unique `(parent_id, position)` and one root per surface keep the order; `CHECK`s keep the
columns of each kind. Deleting a pane deletes its tab and deleting a surface deletes its rows, by
cascade; a workspace's surface has no foreign key to the workspace, so the application removes it
explicitly (`Application.removeWorkspace`). `SurfaceService` reads the surfaces, then all rows
(three queries for `readAll`), and assembles each surface (`assembleTree`, at most the normalizer's
depth); it writes by running the normalizer and replacing the surface's rows in the transaction
(`replaceTreeIn`, batched inserts, indexed by `surface_id`). Rows that cannot make a tree (a stack
with no tab, a stack showing a tab it does not hold, a tree too deep), and a stored tree the
upgrade could not convert (`surfaces.layout_error`, set by migration `0018` with its panes still
linked), make the surface unreadable: an error state, never an empty surface. Every write to it is
refused, the snapshot carries its `layoutError`, and the remedy is a reset (no repair path,
PJ-17): `layout.reset` clears the rows and the error and shows the surface's tab-less panes as the
tabs of one stack in pane order, `dock.reset` closes the dock's panes and seeds it again. The
merge and collapse of a stored dock side apply on the next write, not on load.

**Closing a tab** removes its pane, and a stack whose active tab closes shows its first
remaining tab. The pane's delete removes its tab row by cascade, and in the same transaction its
surface is read tolerating only that hollow shape (an empty stack, a layout tab or a split with no
child vanishes, and a dangling active tab naming the closed pane), normalized and stored
(`SurfaceService.settleIn`); a tree damaged in any other way makes the close fail and write nothing.
A float left with no pane is deleted there. The client avoids that flash: `closePanes` (`@pane-ade/ui`) asks the panes'
`CloseSuccessor` hooks for the pane to show instead, when the focused pane is among those
closing (never in the mobile view), and sends it as `pane.close`'s `activate`. The server
activates it in the same transaction as the removal, on whichever surface held the pane,
and the client focuses it. The navigator answers with the pane of the nearest earlier stop
that is open here and not closing. A close that names nothing (a script, another device)
keeps the first tab, and the navigator then focuses the stop behind, as a second change.

A pane records the pane it was **opened by** (`Pane.openedBy`, the `opened_by` column):
a tab or a split records its source, and `pane.create` records the `openedBy` an open
request passes when it started in a pane, unless the request sets `recordOpenedBy: false`:
that places the pane beside its source with no opener. The column references the opening pane with
`on delete set null`, so closing that pane leaves the panes it opened, opened by none.
A client's copy may still name a closed pane until the next push, so a reader looks the
id up and treats a miss as none. The header of a pane with an opener shows an arrow back to it, and a pane's header
lists the panes opened from it as icons (`pane-relations`, shared with the mobile view).
There is no separate flag for open requests: a tab, a split and a pane a link or file
open made all record the opener the same way.

The **dock** surrounds the workspace and survives workspace switches. It has up
to four sides (`top|bottom|left|right`), one layout tree each (splits of stacks,
the same node type as a workspace layout), in priority order: the
first side spans the full length and later ones nest inside it. Each side is a dock
surface (`order`, `size` and `collapsed` live on it). `DockService` seeds the surfaces once
from `layout.dock`, gives a dock pane that no tab shows (found by a join of `panes` and
`surface_nodes`) a tab of its side, resets them, and keeps sizes, collapse
state and side placement; every other edit is `SurfaceService`'s. A pane row names its
surface (`panes.surface_id`, `Pane.surfaceId`), and a pane of a dock surface is in no workspace.
`paneSurfaceKind` answers a pane's kind, and the client store keeps `surfaces` by id
(`workspaceRoot` and `dockSides` select from it). Each device works in a
workspace of its own (`shellWorkspaceId`: the phone's pick while the shell is the mobile
view, else the active workspace), and a dock pane belongs to that one: the client store
projects dock panes into it, and `startPane` and `restartPane` take the caller's workspace
(`PaneContext`), which the server falls back from to the active workspace only for a caller
that names none, such as a script. A pane's client code reads `shellWorkspaceId` or
`useShellWorkspaceId`, never `activeWorkspaceId` (the `pane-workspace` gate step). A dock
pane that holds a session, such as a terminal, has one session for every client. A pane
moves between a workspace and the dock by changing its surface (`pane.move`,
`pane.moveToDock`); `SurfaceService.movePaneIn` is the one place that changes a pane's
surface, and it writes the row and the rows of both trees in one transaction (the deferred keys
refuse a commit that forgot half); a drop beside a pane whose
tab the destination does not hold is refused before any write. Every `SurfaceService` write asks the
operation for the surface's lock, and the application refuses an edit when the pane changed surface
between the read that chose the lock and the lock (`assertOwner`). A workspace's panes cascade from
its surface, so removing a workspace has one path: `Application.removeWorkspace` closes the panes,
removes the surface (`SurfaceService.removeIn`) and then the row (`WorkspaceService.removeIn`) in one
transaction. `WorkspaceService` has no standalone `remove`, because it does not know the layout tables.
An unreadable dock side is logged as an error and left alone; `dock.reset` is its recovery, and no
banner hides the workspace. A workspace reset keeps its pane rows and shows them as one stack, so no pane stays hidden.
An empty workspace layout has no pane to drop beside, so while a pane
is dragged it is itself a drop target (`data-workspace-drop`): `pane.moveToWorkspace`
makes a dock pane that workspace's first stack, and refuses a workspace that has panes.
A layout tab moves whole with `layoutTabId` on the same procedures: any pane inside it names the tab,
and the tab moves within a surface, to a dock side, to a float, or to another workspace. Its panes
change surface in one transaction and keep their ids; it may join a workspace that has panes, as a stack
of its own; a fixed-size pane in it refuses the move, and a pane not in the named tab is refused.

**Arrange mode** (`ArrangeGuide.tsx (./packages/kernel/shell/src/layout/ArrangeGuide.tsx)`) is the one way to drop and the way to build any
layout. A drag of a pane, a tab or a group's grip turns the guide on until it ends, and the `layout.arrange` command keeps it
on; in that explicit mode a click on a zone opens the picked pane type there (`pane.create` with a `drop`, in one transaction)
and a drag rearranges. The guide is a schematic drawn from the layout trees over the workspace and each dock side where they sit
(measured, so no pane resizes or remounts), with the sizes of the real panels. A frame owns a ring on each side its parent does
not cover: a side parallel to a split's direction is covered for its children (the split's own ring at the ends, a slot between
two), so no two zones give one result, and rings of frames nested deeper than three start collapsed until hovered. The zones map
onto `pane.move`: a strip position is `tab-before`/`tab-after`, a gutter or slot an edge zone on a pane (or, with `targetTabId`, on
the layout tab) of the neighbouring group, the inner ring and middle of a multi-tab group `in-` zones, the content ring of a layout
tab an `in-` zone with `targetTabId`, the ring of a surface `surfaceEdge`, and the grip's drag `wholeStack`. An empty dock side
keeps its `dock-drop` target; the guide never places a float (no float button, no new-float zone) and never crosses workspaces.
A fixed-size pane's dock side is drawn as a frame with no zones. A new sibling takes half of its neighbour's share (the shares are
written before the request, for the panel ids the split will have). The guide has no toolbar and no selection: a click on a zone opens a pane there in the explicit
mode, and `Escape` turns the guide off.

**Maximize** covers the whole window, dock and top bar included. The store's `maximizedId`
names either a pane (the pane header's button, and the `pane.toggleMax` command) or a layout
tab (the `stack-maximize` button at the right end of a tab strip, which keeps every pane and
nested layout in that tab). A pane or tab in the workspace center, or in any dock, can be
maximized. The tree stays mounted: the dock is marked `data-maximized`, CSS hides every dock bar
except the one holding the maximized thing, and that thing lifts over the window (the whole stack when its tab strip shows, so the strip keeps its restore button; a lone pane without a strip lifts its own host), so no pane is
remounted. A float is not maximizable: a pane or layout tab in a float has no maximize.
The maximize covers a tab group: the stack that holds the maximized key as one of its tabs. It follows the group's active tab, so switching tabs (a click, a key or a pushed `pane.activate`), adding a tab, or splitting inside the group keeps the view; `pane.split` takes the maximized key as `within`, and a split of a maximized pane tab nests inside that tab so the new pane stays in the group. Focusing a pane outside the group, a new pane outside it, or moving a pane to a float restores the layout.

A **float** is a surface of kind `float`: a window that holds a layout tree like a workspace, so tabs,
splits, nesting and drops work inside it. It is global like the dock: every workspace shows every
float, and a float pane runs in the workspace its caller works in (`PaneContext`, `contextPane`), as a
dock pane does. Its record is `{ id, kind, root, dx, dy, width, height, z }` (`FloatSurface`; the
geometry columns sit in the `surfaces` table, the tree in `surface_nodes`). Geometry is CSS px; `dx` and `dy` are the window center's offset from the
viewport center, so the server needs no viewport size, and `clampFloatGeometry` keeps the size within
240x160 and 4000 and the offset within 4000. `z` orders the windows and a raise sets the highest `z`
plus one. A pane is floating when `paneSurfaceKind` answers `float`; `Pane` has no flag.
`pane.create` with `floating: true`, or a pane type with `defaultFloating`, opens a new float holding
the pane as its only tab, sized by the type's `floatSize` (default 560x360) and cascaded 24px per
existing float (starting over after eight); `pane.moveToFloat` does the same for an existing pane or
layout tab. The server deletes a float in the transaction in which its tree empties (its last pane
closes or moves out, or `surface.set` clears it); `pane.create` refuses `floating` together with
`surfaceId`, and a `defaultFloating` type with an explicit `surfaceId` unless `floating` is `false`.
A fixed-size pane (the bar) is refused on a float however the float is named. Creating a float and
raising one hold the shared `float-order` lock, so two of them never pick the same `z`. `pane.closeAll`
without a surface leaves floats alone, and the `floating.closeAll` command (`float.closeAll`) closes
the panes of every float. A float whose stored tree or geometry is unreadable is logged as an error with
its id and the remedy, and left out of the snapshot and the pushes with its panes, so it breaks no
read and shows no empty window; `floating.closeAll` or `layout.reset` with its id deletes it with its panes. The client keeps a float's panes in the store's `surfacePanes`, ordered by `z`
(`floatPanes`), and its surface in `surfaces` (`floatSurfaces`), so a float's `state.surface` is pushed
before its `state.panes`. `FloatingLayer` (`@pane-ade/shell`) draws one window per float, back to
front; dragging the handle or the empty part of a tab strip moves it and the grip resizes it, both
through `float.setGeometry`, and a press raises it (`float.raise`). The handle and the grip are
focusable buttons: an arrow key moves or resizes by 8 px (Shift 32 px), and a cancelled drag restores
the window. A window that leaves the store takes the split sizes saved for it out of local storage.
The search window ignores its stored size (the theme sets it to 80%) and shows no grip. The mobile view never draws
windows: it lists float panes in the Dock group of the all-panes list.

The **mobile view** (`MobileShell` in `@pane-ade/shell`) replaces the dock and
the workspace layout on a phone-sized touch-only viewport (below 768px with no fine pointer, so a narrow mouse window stays desktop), or when the user pins a layout with
`shell.toggleMobileView` (a setting of this device, kept in the browser). It
shows one pane at a time: a pane of the workspace it looks at, or of the dock.
One row below is the `mobile` bar (`MobileBar`), drawn in the desktop bar's three
regions, left, center and right: the dock's bar pane gives it in its `mobile` config,
or each region is composed like the desktop's from the commands (`view: "mobile"`)
and widgets (`mobile`) that place themselves on the mobile view. By default the left
holds back and forward (`mobile.back`, `mobile.forward`), the center the agent dots
with a short title each (`agents.dots`, 12 characters, the same widget as the
desktop bar's), and the right the
all-panes list (`mobile.allPanes`) and search. A command entry in it receives the
view's `workspaceId`, so a preview on the desktop steps its own view. The desktop
bar never draws it.

A phone has no panes of its own. Its panes are the workspace's: a pane opened
in the mobile view is created in the workspace as a silent tab of the first
stack (`pane.create` with `activate: false`), and closing a pane from the
phone closes it on the desktop. What the view shows is the workspace's **mobile
view record** (`mobile_views`, kept by the layout service): the history, which
stop is shown. The server applies each phone request to the record
under the workspace's lock (`mobile.update`) and pushes the result (`state.mobile`,
and every snapshot), so every phone and every desktop preview shows the same
thing. A closed pane is removed from every record in the transaction that closes
it, so a view never points at a pane that is gone. Each device keeps only its own
layout pin and the workspace its phone looks at (`mobileDevice`, so a phone moving
to another workspace does not move the desktop). Focusing a pane in the mobile
view never sends `pane.activate` or `workspace.activate`.

Pane types declare **traits** on their `PaneDefinition` (`headerless`,
`fixedSize: "fit"`, `closable: false`, `narrow`). Stacks and docks read them without
naming a pane type: a fixed-size dock side has no resize handle and cannot
collapse, a fixed-size pane is alone on its dock side (the dock refuses a tab,
split, nest or drop that would join it, and the pane never moves to a workspace),
and the server refuses to close a locked pane unless the dock is being reset. The mobile view reads `narrow`: a pane type that has not declared
it works at phone width is shown behind a best-on-desktop notice.

The top bar is the shell's `bar` pane type (`packages/kernel/shell/src/bar`), docked
on the top side by default and alone on its side. Its entries are command buttons
and command menus. A command may carry a `bar` placement in its metadata, and the
bar composes its default entries from the runtime command registry, so it names no
pane. `ui.topbar` and `layout.edgy` no longer exist. When no dock side shows a bar,
the shell renders the same bar with the default entries and a dock reset.
