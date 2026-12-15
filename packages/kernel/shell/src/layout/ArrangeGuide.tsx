import { type LayoutNode, panesOf } from "@pane-ade/core";
import { clientState, shellWorkspaceId, useClient, useClientState } from "@pane-ade/ui";
import { findPane, useDockSides, workspaceRoot } from "@pane-ade/ui/host";
import {
  type ReactElement,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Box } from "./arrange-geometry.ts";
import { buildGuide, type GuideSurfaceRoot } from "./arrange-model.ts";
import { openPaneAtZone } from "./arrange-open.ts";
import { readZone } from "./arrange-zone-dom.ts";
import { GuideFrame } from "./GuideFrame.tsx";
import { dragSourcePanes, zoneGhost } from "./pane-drag.ts";

const WORKSPACE_SURFACE = "workspace";

/** Where a surface sits in the dock, measured from the layout the guide covers. */
interface SurfaceBox extends Box {
  fixed: boolean;
}

// The boxes of the workspace's area and every dock side, relative to the dock element
function measureSurfaces(host: HTMLElement): Record<string, SurfaceBox> {
  const base = host.getBoundingClientRect();
  const boxOf = (element: HTMLElement): SurfaceBox => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left - base.left,
      top: rect.top - base.top,
      width: rect.width,
      height: rect.height,
      fixed: element.dataset.fixed !== undefined,
    };
  };
  const boxes: Record<string, SurfaceBox> = {};
  const center = host.querySelector<HTMLElement>('[data-pane-ade-slot="layout-center"]');
  if (center) boxes[WORKSPACE_SURFACE] = boxOf(center);
  for (const side of host.querySelectorAll<HTMLElement>('[data-pane-ade-slot="dock-side"]')) {
    boxes[`dock:${side.dataset.side}`] = boxOf(side);
  }
  return boxes;
}

const placed = (box: SurfaceBox | undefined) =>
  box && box.width > 0
    ? { left: box.left, top: box.top, width: box.width, height: box.height }
    : undefined;

interface FixedProps {
  root: LayoutNode;
}

// A dock side that sizes to its pane (the bar) is alone on its side: drawn as a frame with no zones
function GuideFixed({ root }: FixedProps): ReactElement {
  const paneId = root.type === "stack" ? root.active : (panesOf(root)[0] ?? "");
  const pane = useClientState((s) => findPane(s, paneId));
  const client = useClient();
  return (
    <div data-pane-ade-slot="arrange-frame" data-type="fixed">
      {pane ? client.paneTitle(pane) : paneId}
    </div>
  );
}

// @unit client.arrange-guide Draw the layout as a guide of every place a pane or a group can land, over the real layout
// A schematic built from the layout trees (`buildGuide`) and placed over the workspace and each dock
// side where they are, so nothing resizes and no pane remounts. It shows while a pane or group is dragged
// and, once asked (`layout.arrange`), until it is turned off. In the explicit mode clicking a zone opens
// a pane there, and `Escape` turns the guide off. The ghost previews the drop under the pointer.
export function ArrangeGuide(): ReactElement | null {
  const mode = useClientState((s) => s.arrangeMode);
  if (mode === "off") return null;
  return <GuideOverlay explicit={mode === "explicit"} />;
}

interface OverlayProps {
  explicit: boolean;
}

function GuideOverlay({ explicit }: OverlayProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const workspaceId = useClientState(shellWorkspaceId);
  const workspace = useClientState((s) => workspaceRoot(s, workspaceId));
  const sides = useDockSides();
  const drag = useClientState((s) => s.paneDrag);
  const surfaceVersion = useClientState((s) => s.surfaces);
  const [boxes, setBoxes] = useState<Record<string, SurfaceBox>>({});
  const [hover, setHover] = useState<Box | null>(null);

  const surfaces: GuideSurfaceRoot[] = [
    ...(workspaceId === null ? [] : [{ id: workspaceId, root: workspace }]),
    ...sides.map((side) => ({ id: side.id, root: side.root })),
  ];
  const carried = new Set(
    drag
      ? dragSourcePanes(
          drag,
          surfaces.map((surface) => surface.root),
        )
      : [],
  );

  // Measure after every render that can move a surface, and again when the dock resizes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the layout the guide covers changes with these
  useLayoutEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    const measure = () => setBoxes(measureSurfaces(host));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [surfaceVersion, sides]);

  useEffect(() => {
    if (!explicit) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") clientState().setArrangeMode("off");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [explicit]);

  const onClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest("button:not([role='tab'])")) return;
    const zoneElement = target.closest<HTMLElement>("[data-arrange-zone]");
    if (!zoneElement) return;
    const zone = readZone(zoneElement);
    if (explicit && zone) openPaneAtZone(zone.drop, zone.sibling);
  };
  const onPointerOver = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (drag) return;
    const zone =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-arrange-zone]")
        : null;
    setHover(zone ? zoneGhost(zone) : null);
  };

  const ghost = drag ? drag.ghost : hover;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a pointer-only schematic; its zones take no keyboard drop, and the Escape key is bound on the window
    <div
      ref={ref}
      data-pane-ade-slot="arrange-guide"
      data-mode={explicit ? "explicit" : "drag"}
      onClick={onClick}
      onPointerOver={onPointerOver}
      onPointerLeave={() => setHover(null)}
    >
      {surfaces.map((surface) => {
        const key = surface.id === workspaceId ? WORKSPACE_SURFACE : surface.id;
        const box = boxes[key];
        if (!surface.root) return null;
        return (
          <div
            key={surface.id}
            data-pane-ade-slot="arrange-surface"
            data-kind={surface.id === workspaceId ? "workspace" : "dock"}
            style={placed(box)}
          >
            {box?.fixed ? (
              <GuideFixed root={surface.root} />
            ) : (
              <GuideFrame
                node={buildGuide(
                  surface.root,
                  carried,
                  surface.id === workspaceId ? "root" : surface.id.replace("dock:", "dock-"),
                )}
                grow={1}
                explicit={explicit}
              />
            )}
          </div>
        );
      })}
      {ghost && (
        <div
          data-pane-ade-slot="arrange-ghost"
          style={{ left: ghost.left, top: ghost.top, width: ghost.width, height: ghost.height }}
        />
      )}
    </div>
  );
}
