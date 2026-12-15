import { dockSurfaceId } from "@pane-ade/core";
import { clientState, trpcSend, useClient, useClientState } from "@pane-ade/ui";
import {
  clampDockSize,
  DOCK_DEFAULT_SIZE,
  DOCK_MAX_SIZE,
  DOCK_MIN_SIZE,
  type DockSide,
  type DockSurface,
  type LayoutNode,
  useDockSides,
} from "@pane-ade/ui/host";
import {
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
} from "react";
import { ArrangeGuide } from "./ArrangeGuide.tsx";
import { openPaneOnSurface } from "./arrange-open.ts";
import { dockSizeForKey } from "./dock-resize.ts";
import { LayoutErrorBanner } from "./LayoutErrorBanner.tsx";
import { LayoutView } from "./LayoutView.tsx";
import { dragAllowsSideDrops } from "./pane-drag.ts";

const setLayoutResizing = (resizing: boolean): void => {
  clientState().setLayoutResizing(resizing);
};

// @unit client.workspace-layout Render the workspace inside the persistent dock
// The dock's sides are nested in priority order: the first side
// spans the full length and each later side sits in what is left, so
// reordering the dock surfaces' `order` changes which side owns the corners. A side
// with no pane renders no bar but keeps its wrapper, so the tree around the
// workspace never changes shape (a change would remount every pane, and a
// drag that starts by showing drop targets would unmount its own source). Maximizing keeps this
// tree mounted: the dock is marked `data-maximized`, CSS hides its bars and lifts the maximized
// pane or layout tab over the whole window, so nothing remounts. A workspace whose stored
// layout cannot be read shows the error and its reset in place of the tree,
// because no pane can be added to an unreadable layout either.
export function WorkspaceLayout({ root }: { root: LayoutNode | null | undefined }): ReactElement {
  const sides = useDockSides();
  const maximizedId = useClientState((s) => s.maximizedId);
  const layoutError = useClientState((s) => s.layoutError);
  const maximized = maximizedId !== null && layoutError === null;

  return (
    <div data-pane-ade-slot="dock" data-maximized={maximized || undefined}>
      <DockLevel sides={sides} index={0}>
        <div data-pane-ade-slot="layout-center">
          {layoutError && <LayoutErrorBanner error={layoutError} />}
          {layoutError ? null : <LayoutView node={root} />}
        </div>
      </DockLevel>
      <ArrangeGuide />
    </div>
  );
}

// @unit client.dock-level Render one dock side around everything of lower priority
// Top and left sides come before the inner content, bottom and right
// after it. A side without a pane contributes no bar.
function DockLevel({
  sides,
  index,
  children,
}: {
  sides: readonly DockSurface[];
  index: number;
  children: ReactNode;
}): ReactNode {
  const client = useClient();
  // An empty side is a target while a pane is dragged, and while the arrange guide is on with nothing in hand.
  const sideDrops = useClientState(
    (s) =>
      (s.arrangeMode !== "off" && s.paneDrag === null) ||
      dragAllowsSideDrops(s, (type) => client.panes[type]?.traits?.fixedSize),
  );
  const entry = sides[index];
  if (!entry) return children;
  const inner = (
    <DockLevel sides={sides} index={index + 1}>
      {children}
    </DockLevel>
  );
  const before = entry.side === "top" || entry.side === "left";
  const bar = entry.root ? (
    <DockSideBar entry={entry} />
  ) : sideDrops ? (
    <DockDrop side={entry.side} />
  ) : null;
  return (
    <div data-pane-ade-slot="dock-level" data-side={entry.side}>
      {before && bar}
      <div data-pane-ade-slot="dock-inner">{inner}</div>
      {!before && bar}
    </div>
  );
}

// @unit client.dock-drop Offer an empty dock side as a drop target while a pane is dragged
// Dropping on it sends the pane to that side, and in the explicit arrange mode a click opens a
// pane there. It exists only while arranging, so an empty side stays invisible the rest of the time.
function DockDrop({ side }: { side: DockSide }) {
  const over = useClientState((s) => s.paneDrag?.side === side);
  const explicit = useClientState((s) => s.arrangeMode === "explicit");
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a click opens a pane only in the explicit arrange mode, which is pointer-only
    <div
      data-pane-ade-slot="dock-drop"
      onClick={explicit ? () => openPaneOnSurface(dockSurfaceId(side)) : undefined}
      data-dock-drop={side}
      data-side={side}
      data-over={over || undefined}
    />
  );
}

// @unit client.dock-side-bar Render one dock side as a resizable bar, or a strip when collapsed
// The bar is a pixel-sized column or row; dragging its handle updates
// it live and stores the size in the dock record when released. A collapsed
// side is a thin strip that expands on click. A side that is one stack
// with a fixed-size pane sizes to its content and has neither handle nor collapse. The side's
// tree renders like a workspace layout: panes drag, split and group as tabs.
function DockSideBar({ entry }: { entry: DockSurface }) {
  const { side, root } = entry;
  // NOTE: The record is the truth. A drag writes its optimistic size straight to the
  // element; the next push re-renders with the stored size.
  const recordSize = clampDockSize(entry.size ?? DOCK_DEFAULT_SIZE);
  const barRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ start: 0, size: 0, next: 0, active: false });
  const listeners = useRef<{ move: (event: PointerEvent) => void; up: () => void } | null>(null);
  const client = useClient();
  const surfacePanes = useClientState((s) => s.surfacePanes);
  // NOTE: A side is fixed-size only while it is one stack whose active pane is; a split
  // side always has a resizable size (the server's collapse rule matches).
  const activeId = root?.type === "stack" ? root.active : undefined;
  const fixed = surfacePanes.some(
    (pane) => pane.id === activeId && client.panes[pane.type]?.traits?.fixedSize === "fit",
  );

  useEffect(
    () => () => {
      const registered = listeners.current;
      if (!registered) return;
      listeners.current = null;
      drag.current.active = false;
      window.removeEventListener("pointermove", registered.move);
      window.removeEventListener("pointerup", registered.up);
      window.removeEventListener("pointercancel", registered.up);
      setLayoutResizing(false);
    },
    [],
  );

  if (!root) return null;
  const horizontal = side === "top" || side === "bottom";

  if (entry.collapsed && !fixed) {
    return (
      <button
        type="button"
        data-pane-ade-slot="dock-strip"
        data-side={side}
        aria-label={`Expand the ${side} dock`}
        onClick={() => trpcSend("dock.setCollapsed", { side, collapsed: false })}
      />
    );
  }

  const position = (event: { clientX: number; clientY: number }) =>
    horizontal ? event.clientY : event.clientX;
  const applySize = (size: number): void => {
    const element = barRef.current;
    if (!element) return;
    if (horizontal) element.style.height = `${size}px`;
    else element.style.width = `${size}px`;
  };
  const move = (event: PointerEvent) => {
    if (!drag.current.active) return;
    const delta =
      side === "top" || side === "left"
        ? position(event) - drag.current.start
        : drag.current.start - position(event);
    drag.current.next = clampDockSize(drag.current.size + delta);
    applySize(drag.current.next);
  };
  const up = () => {
    if (!drag.current.active) return;
    drag.current.active = false;
    listeners.current = null;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    trpcSend("dock.setSize", { side, size: drag.current.next });
    setLayoutResizing(false);
  };
  // @unit client.dock-resize-drag Resize a dock side by dragging its handle, saving the size on release
  const down = (event: ReactPointerEvent) => {
    event.preventDefault();
    drag.current = { active: true, start: position(event), size: recordSize, next: recordSize };
    listeners.current = { move, up };
    setLayoutResizing(true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  // @unit client.dock-resize-key Resize a dock side from the keyboard on its handle
  // A keyboard resize writes the same optimistic style the pointer does, so the
  // next arrow key continues from where the last one left off.
  const onKeyDown = (event: ReactKeyboardEvent<HTMLHRElement>) => {
    const styled = horizontal ? barRef.current?.style.height : barRef.current?.style.width;
    const parsed = styled ? Number.parseFloat(styled) : Number.NaN;
    // @call client.dock-size-for-key Map the key to a dock size
    const next = dockSizeForKey(event.key, side, Number.isFinite(parsed) ? parsed : recordSize);
    if (next === null) return;
    event.preventDefault();
    applySize(next);
    trpcSend("dock.setSize", { side, size: next });
  };

  // NOTE: A re-render during a drag (the store changed under it) keeps the size the
  // pointer last produced instead of snapping back to the stored one.
  const size = drag.current.active ? drag.current.next : recordSize;
  const bar = (
    <div
      ref={barRef}
      data-pane-ade-slot="dock-side"
      data-side={side}
      data-fixed={fixed || undefined}
      style={fixed ? undefined : horizontal ? { height: size } : { width: size }}
    >
      <LayoutView node={root} path={`dock-${side}`} drag="all" />
    </div>
  );
  if (fixed) return bar;
  const handle = (
    <hr
      data-pane-ade-slot="dock-resize"
      data-side={side}
      tabIndex={0}
      aria-label={`Resize the ${side} dock`}
      aria-orientation={horizontal ? "horizontal" : "vertical"}
      aria-valuemin={DOCK_MIN_SIZE}
      aria-valuemax={DOCK_MAX_SIZE}
      aria-valuenow={size}
      aria-valuetext={`${size} pixels`}
      onPointerDown={down}
      onKeyDown={onKeyDown}
    />
  );
  const before = side === "top" || side === "left";
  return (
    <>
      {before ? bar : handle}
      {before ? handle : bar}
    </>
  );
}
