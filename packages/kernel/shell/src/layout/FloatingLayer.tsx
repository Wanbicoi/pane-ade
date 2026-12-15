import type { FloatSurface } from "@pane-ade/core";
import { clientState, trpcSend, useClientState } from "@pane-ade/ui";
import { ErrorBoundary, floatSurfaces } from "@pane-ade/ui/host";
import {
  type CSSProperties,
  type ReactElement,
  type PointerEvent as ReactPointerEvent,
  useMemo,
  useRef,
} from "react";
import { needsRaise } from "./float-geometry.ts";
import { useForgetRemovedFloats } from "./float-split-sizes.ts";
import { LayoutView } from "./LayoutView.tsx";
import {
  type FloatFrameVariables,
  floatFrameVariables,
  useFloatGesture,
} from "./use-float-gesture.ts";

// A press on the empty part of a tab strip carries the window; a tab or a button there keeps its own press.
function onEmptyStrip(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    target.closest('[data-pane-ade-slot="stack-tabs"]') !== null &&
    target.closest("button") === null
  );
}

// @unit client.floating-layer Render one window per floating surface
// Each float is a small workspace: its tree is drawn by the same layout view as the workspace, so
// tabs, splits and drop zones work inside it. The windows stack by their `z`. A window that leaves
// the store takes the split sizes saved for it out of local storage.
export function FloatingLayer(): ReactElement {
  const surfaces = useClientState((state) => state.surfaces);
  const floats = useMemo(() => floatSurfaces({ surfaces }), [surfaces]);
  useForgetRemovedFloats(floats);

  return (
    <div data-pane-ade-slot="floating-layer">
      {floats.map((surface) => (
        <FloatWindow key={surface.id} surface={surface} />
      ))}
    </div>
  );
}

interface FloatWindowProps {
  surface: FloatSurface;
}

interface FloatWindowStyle extends CSSProperties, FloatFrameVariables {
  "--pane-ade-float-z": number;
}

// @unit client.float-window Render one floating window with its tree, drag handle and resize grip
// The record's placement goes out as CSS variables that index.css places the window with, so a
// theme can place or size a window with a plain rule. A press anywhere in the window raises it;
// the thin handle and the empty part of a tab strip carry it, the grip stretches it; both take
// the arrow keys too (8 px, Shift 32 px). A window
// with no tree draws nothing: the server deletes it.
function FloatWindow({ surface }: FloatWindowProps): ReactElement | null {
  const frame = useRef<HTMLDivElement>(null);
  const { begin, step } = useFloatGesture(surface, frame);
  if (surface.root === null) return null;

  const style: FloatWindowStyle = {
    ...floatFrameVariables(surface),
    "--pane-ade-float-z": surface.z,
  };

  const raise = (): void => {
    // @call client.float-needs-raise Skip the request for the window already on top
    if (needsRaise(floatSurfaces(clientState()), surface.id)) {
      trpcSend("float.raise", { surfaceId: surface.id });
    }
  };
  const carryByStrip = (event: ReactPointerEvent): void => {
    if (onEmptyStrip(event.target)) begin(event, "move");
  };

  return (
    <div
      ref={frame}
      data-pane-ade-slot="floating-window"
      data-float-surface={surface.id}
      style={style}
      onPointerDownCapture={raise}
      onPointerDown={carryByStrip}
    >
      <div
        data-pane-ade-slot="floating-window-handle"
        role="button"
        tabIndex={0}
        aria-label="Move floating window"
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
        onPointerDown={(e) => begin(e, "move")}
        onKeyDown={(e) => step(e, "move")}
      />
      <ErrorBoundary label="floating window">
        <LayoutView node={surface.root} path={`float-${surface.id}`} />
      </ErrorBoundary>
      <div
        data-pane-ade-slot="floating-window-resize"
        role="button"
        tabIndex={0}
        aria-label="Resize floating window"
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
        onPointerDown={(e) => begin(e, "resize")}
        onKeyDown={(e) => step(e, "resize")}
      />
    </div>
  );
}
