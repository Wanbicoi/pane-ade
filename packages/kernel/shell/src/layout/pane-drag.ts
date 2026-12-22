import { type ClientState, clientState, shellWorkspaceId, trpcSend } from "@pane-ade/ui";
import {
  DOCK_SIDES,
  type DockSide,
  findLayoutTab,
  type LayoutNode,
  type PaneDrag,
  panesOf,
  shownRoots,
} from "@pane-ade/ui/host";
import type { PointerEvent as ReactPointerEvent } from "react";
import { type Box, ghostBox, type StripTab, stripInsertAt } from "./arrange-geometry.ts";
import { groupPanes, zoneDropParams } from "./arrange-model.ts";
import { saveSiblingSizes } from "./arrange-sizes.ts";
import { readZone } from "./arrange-zone-dom.ts";
import { createTabDwell } from "./tab-dwell.ts";

const DRAG_THRESHOLD = 5;
function isDockSide(value: string | undefined): value is DockSide {
  return DOCK_SIDES.some((side) => side === value);
}
/** NOTE: Ends the drag in progress. It lives outside the component: opening a tab mid-drag can unmount the dragged header. */
let endDrag: (() => void) | null = null;

type LayoutState = Pick<
  ClientState,
  | "surfaces"
  | "shellMode"
  | "mobileDevice"
  | "workspaces"
  | "activeWorkspaceId"
  | "panes"
  | "surfacePanes"
>;

/** The roots the shell draws: the shown workspace's layout, then every dock side's tree. */
export function layoutRoots(state: LayoutState): Array<LayoutNode | null> {
  return shownRoots(state, shellWorkspaceId(state));
}

// @unit client.layout-tab-panes List the panes a layout tab holds, found in any of the roots (empty when none)
export function layoutTabPaneIds(
  roots: ReadonlyArray<LayoutNode | null | undefined>,
  tabId: string,
): string[] {
  // @call core.find-layout-tab Find the layout tab with this id
  const tab = findLayoutTab(roots, tabId);
  return tab ? panesOf(tab.layout) : [];
}

// @unit client.drag-source-panes List the panes a drag takes along: its source pane, every pane of a dragged layout tab, or every pane of a dragged tab group
export function dragSourcePanes(
  source: Pick<PaneDrag, "sourceId" | "sourceTabId" | "wholeStack">,
  roots: ReadonlyArray<LayoutNode | null | undefined>,
): string[] {
  if (source.wholeStack) {
    // @call client.arrange-group-panes Find the group the source tab names
    const held = roots.flatMap((root) => groupPanes(root, source.sourceTabId ?? source.sourceId));
    return [...new Set([source.sourceId, ...held])];
  }
  if (source.sourceTabId === undefined) return [source.sourceId];
  return [...new Set([source.sourceId, ...layoutTabPaneIds(roots, source.sourceTabId)])];
}

// @unit client.side-drops-allowed Tell whether panes of these types may drop on a dock side or an empty workspace
// A fixed-size pane (the bar) is never offered a side or a workspace; the server refuses it too.
export function sideDropsAllowed(
  paneTypes: readonly string[],
  fixedSizeOf: (paneType: string) => string | undefined,
): boolean {
  return paneTypes.every((type) => fixedSizeOf(type) !== "fit");
}

/** Whether the drag in progress may show dock side and empty workspace drops; false without a drag. */
export function dragAllowsSideDrops(
  state: LayoutState & Pick<ClientState, "paneDrag">,
  fixedSizeOf: (paneType: string) => string | undefined,
): boolean {
  const drag = state.paneDrag;
  if (!drag) return false;
  const types = dragSourcePanes(drag, layoutRoots(state)).flatMap((paneId) => {
    const pane =
      state.panes.find((p) => p.id === paneId) ?? state.surfacePanes.find((p) => p.id === paneId);
    return pane ? [pane.type] : [];
  });
  return sideDropsAllowed(types, fixedSizeOf);
}

function closedTabAt(own: ReadonlySet<string>, x: number, y: number): string | null {
  const tab = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-tab-open]");
  const paneId = tab?.dataset.tabOpen;
  return tab && paneId && !own.has(paneId) && tab.getAttribute("aria-selected") !== "true"
    ? paneId
    : null;
}

const boxOf = (rect: DOMRect): Box => ({
  left: rect.left,
  top: rect.top,
  width: rect.width,
  height: rect.height,
});

// The drop a pointer over a guide strip gives: before or after the tab it is near, with a line between tabs
function stripTargetAt(
  strip: HTMLElement,
  own: ReadonlySet<string>,
  point: { x: number; y: number },
) {
  const vertical = strip.dataset.orientation === "vertical";
  const tabs = Array.from(strip.querySelectorAll<HTMLElement>("[data-tab-key]"));
  const along = (rect: DOMRect): StripTab =>
    vertical ? { start: rect.top, size: rect.height } : { start: rect.left, size: rect.width };
  const hit = stripInsertAt(
    tabs.map((tab) => along(tab.getBoundingClientRect())),
    vertical ? point.y : point.x,
  );
  const tab = hit && tabs[hit.index];
  const lead = tab?.dataset.tabOpen;
  const key = tab?.dataset.tabKey;
  // The dragged pane's own tab is no place to land beside.
  if (!hit || !tab || !lead || !key || own.has(lead)) return { target: null };
  const rect = tab.getBoundingClientRect();
  const at = hit.zone === "tab-before" ? 0 : 1;
  const ghost: Box = vertical
    ? { left: rect.left, top: rect.top + at * rect.height - 2, width: rect.width, height: 4 }
    : { left: rect.left + at * rect.width - 2, top: rect.top, width: 4, height: rect.height };
  return {
    target: {
      paneId: lead,
      zone: hit.zone,
      ...(key === lead ? {} : { tabId: key }),
    },
    ghost,
  };
}

// The box that previews a zone element: its frame, its body or its own place
export function zoneGhost(element: HTMLElement): Box | null {
  const zone = readZone(element);
  if (!zone) return null;
  const frame = element.closest<HTMLElement>("[data-arrange-frame]");
  const body = element.closest<HTMLElement>("[data-arrange-body]");
  return ghostBox(
    { kind: zone.kind, side: zone.side },
    {
      frame: boxOf((frame ?? element).getBoundingClientRect()),
      body: body ? boxOf(body.getBoundingClientRect()) : null,
      zone: boxOf(element.getBoundingClientRect()),
    },
  );
}

function targetAt(own: ReadonlySet<string>, x: number, y: number) {
  const hit = document.elementFromPoint(x, y);
  const dockSide = hit?.closest<HTMLElement>("[data-dock-drop]")?.dataset.dockDrop;
  if (isDockSide(dockSide)) return { target: null, side: dockSide };
  const workspaceId = hit?.closest<HTMLElement>("[data-workspace-drop]")?.dataset.workspaceDrop;
  if (workspaceId) return { target: null, workspaceId };
  // A strip answers for its tabs and the space between them; a pointer on its buttons still reads
  // as near the end tab.
  const strip = hit?.closest<HTMLElement>("[data-arrange-strip]");
  if (strip) return stripTargetAt(strip, own, { x, y });
  const element = hit?.closest<HTMLElement>("[data-arrange-zone]");
  const zone = element && readZone(element);
  if (!element || !zone) return { target: null };
  if (own.has(zone.drop.paneId)) return { target: null };
  return {
    target: {
      paneId: zone.drop.paneId,
      zone: zone.drop.zone,
      ...(zone.drop.tabId === undefined ? {} : { tabId: zone.drop.tabId }),
      ...(zone.drop.surfaceEdge ? { surfaceEdge: true } : {}),
    },
    ghost: zoneGhost(element) ?? undefined,
    ...(zone.sibling ? { sibling: zone.sibling } : {}),
  };
}

/** What a drag carries beyond its source pane, and whether the source may start one. */
interface DragSource {
  /** False leaves the source inert, as a pane that is not tiled; default true. */
  enabled?: boolean;
  /** Drags the layout tab that holds the pane as one tab. */
  layoutTabId?: string;
  /** Drags every tab of the group holding the pane, so the group keeps its strip. */
  wholeStack?: boolean;
}

// @unit client.use-pane-drag Move panes, or a whole layout tab, by dragging them to a tab insertion position or drop zone
// Returns a pointer-down handler for the header or a tab's strip button. After a small
// threshold the drag publishes its target in the store so tabs can show their
// insertion position and panes can draw the drop overlay; releasing over a
// target sends `pane.move`, while Escape,
// pointer cancel or a release elsewhere leaves the layout alone. Presses on
// header buttons never start a drag. With `layoutTabId` the source is that layout
// tab: `paneId` is its first pane, its panes are never targets, and the moves name the tab
// so it moves as a whole; with `wholeStack` it is the group of tabs around that tab. A drag turns the
// arrange guide on until it ends.
export function usePaneDrag(
  paneId: string,
  { enabled = true, layoutTabId, wholeStack }: DragSource = {},
): (event: ReactPointerEvent<HTMLElement>) => void {
  return (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || event.button !== 0) return;
    // A press in a portal (the ... menu, a popover) bubbles here through React but is not in the header's DOM.
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    if (
      event.target instanceof Element &&
      event.target.closest('[data-pane-ade-slot="pane-actions"]')
    )
      return;
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    const source = {
      sourceId: paneId,
      sourceTabId: layoutTabId,
      ...(wholeStack ? { wholeStack: true } : {}),
    };
    const own = new Set(dragSourcePanes(source, layoutRoots(clientState())));
    const tabPart = {
      ...(layoutTabId === undefined ? {} : { layoutTabId }),
      ...(wholeStack ? { wholeStack: true } : {}),
    };
    let active = false;
    const store = clientState();
    // @call client.tab-dwell Open the tab the pointer rests on
    const dwell = createTabDwell((id) => void trpcSend("pane.activate", { paneId: id }));

    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      dwell.clear();
      endDrag = null;
      if (active) {
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        store.setPaneDrag(null);
        store.setLayoutResizing(false);
        // The guide a drag turned on goes with it; one the user asked for stays.
        if (clientState().arrangeMode === "drag") store.setArrangeMode("off");
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (!active) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return;
        active = true;
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
        window.getSelection()?.removeAllRanges();
        store.setLayoutResizing(true);
        if (clientState().arrangeMode === "off") store.setArrangeMode("drag");
      }
      dwell.point(closedTabAt(own, e.clientX, e.clientY));
      store.setPaneDrag({ ...source, ...targetAt(own, e.clientX, e.clientY) });
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const drag = active ? clientState().paneDrag : null;
      end();
      const { panes, surfacePanes } = clientState();
      if (![...panes, ...surfacePanes].some((p) => p.id === paneId)) return;
      if (drag?.side) {
        void trpcSend("pane.moveToDock", { paneId, side: drag.side, ...tabPart });
      } else if (drag?.workspaceId) {
        void trpcSend("pane.moveToWorkspace", {
          paneId,
          workspaceId: drag.workspaceId,
          ...(layoutTabId === undefined ? {} : { layoutTabId }),
        });
      } else if (drag?.target) {
        // @call client.arrange-save-sibling-sizes Give the new group half of its neighbour's share
        if (drag.sibling) saveSiblingSizes(drag.sibling);
        void trpcSend("pane.move", {
          paneId,
          ...zoneDropParams({
            paneId: drag.target.paneId,
            zone: drag.target.zone,
            tabId: drag.target.tabId,
            surfaceEdge: drag.target.surfaceEdge,
          }),
          ...tabPart,
        });
      }
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId === pointerId) end();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      end();
    };

    endDrag?.();
    endDrag = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  };
}
