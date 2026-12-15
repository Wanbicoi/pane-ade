import type { FloatGeometry, FloatSurface } from "@pane-ade/core";
import { clientState, reportError, trpcMutate } from "@pane-ade/ui";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import {
  dragFloatGeometry,
  floatKeyDelta,
  type PointerDelta,
  resizeFloatGeometry,
} from "./float-geometry.ts";

/** What a pointer gesture on a floating window does: carry the window, or stretch it. */
type FloatGesture = "move" | "resize";

const GEOMETRY: Record<FloatGesture, (start: FloatGeometry, delta: PointerDelta) => FloatGeometry> =
  {
    move: dragFloatGeometry,
    resize: resizeFloatGeometry,
  };

/** The CSS variables a window frame is placed and sized by. */
export interface FloatFrameVariables {
  "--pane-ade-float-w": string;
  "--pane-ade-float-h": string;
  "--pane-ade-float-dx": string;
  "--pane-ade-float-dy": string;
}

/**
 * The frame's variables for a placement. The frame sets them from its record, and a gesture
 * writes them straight to the element, so a drag follows the pointer with no render.
 */
export function floatFrameVariables(geometry: FloatGeometry): FloatFrameVariables {
  return {
    "--pane-ade-float-w": `${geometry.width}px`,
    "--pane-ade-float-h": `${geometry.height}px`,
    "--pane-ade-float-dx": `${geometry.dx}px`,
    "--pane-ade-float-dy": `${geometry.dy}px`,
  };
}

/** What a window's gesture handlers do: begin a pointer gesture, or take one keyboard step. */
interface FloatGestures {
  begin(event: ReactPointerEvent, gesture: FloatGesture): void;
  step(event: ReactKeyboardEvent, gesture: FloatGesture): void;
}

// @unit client.use-float-gesture Drag, resize or key-step a floating window and save its placement
// The record is the truth: a gesture writes its optimistic placement to the frame element, and the
// release (or each key step) sends it with `float.setGeometry`; the next push brings the clamped
// record back. A cancelled gesture puts the window back and saves nothing, and so does one that
// is still running when the window unmounts. Each save and each new gesture takes the next
// sequence number, and an answer settles the frame only while it is still the latest, so a slow
// answer never undoes what the user did after it.
export function useFloatGesture(
  surface: FloatSurface,
  frame: RefObject<HTMLElement | null>,
): FloatGestures {
  const record = useRef(surface);
  record.current = surface;
  const running = useRef<(() => void) | null>(null);
  const sequence = useRef(0);
  // The placement drawn on the element while it differs from the record; a key step builds on it.
  const shown = useRef<FloatGeometry | null>(null);

  useEffect(() => () => running.current?.(), []);

  // Where the window is now: what is drawn, else what the record says.
  const current = (): FloatGeometry => {
    const { dx, dy, width, height } = record.current;
    return shown.current ?? { dx, dy, width, height };
  };

  const place = (placement: FloatGeometry): void => {
    shown.current = placement;
    for (const [name, value] of Object.entries(floatFrameVariables(placement))) {
      frame.current?.style.setProperty(name, value);
    }
  };

  // The server's answer wins over what the gesture drew; a push that changes nothing would
  // leave the drawn placement on the element, so it is written back here.
  const settle = (token: number, placement: FloatGeometry): void => {
    if (token !== sequence.current) return;
    place(placement);
    shown.current = null;
  };

  const save = (placement: FloatGeometry): void => {
    sequence.current += 1;
    const token = sequence.current;
    // @call server.app-set-float-geometry Save the placement; the server answers with the clamped one
    trpcMutate("float.setGeometry", { surfaceId: record.current.id, ...placement }).then(
      (saved) => settle(token, saved ?? record.current),
      (error) => {
        reportError(error, { source: "trpc.float.setGeometry" });
        settle(token, record.current);
      },
    );
  };

  const begin: FloatGestures["begin"] = (event, gesture) => {
    if (event.button !== 0) return;
    event.preventDefault();
    running.current?.();
    sequence.current += 1;
    const drawn = shown.current;
    const start = current();
    const origin = { x: event.clientX, y: event.clientY };
    const pointerId = event.pointerId;
    let next = start;

    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      running.current = null;
      clientState().setLayoutResizing(false);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      next = GEOMETRY[gesture](start, { x: e.clientX - origin.x, y: e.clientY - origin.y });
      place(next);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      stop();
      if (JSON.stringify(next) === JSON.stringify(start)) {
        shown.current = drawn;
        return;
      }
      save(next);
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      stop();
      place(start);
      shown.current = drawn;
    };

    running.current = stop;
    clientState().setLayoutResizing(true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  const step: FloatGestures["step"] = (event, gesture) => {
    // @call client.float-key-delta Map the key to a distance
    const delta = floatKeyDelta(event.key, { shift: event.shiftKey });
    if (delta === null) return;
    event.preventDefault();
    const start = current();
    const next = GEOMETRY[gesture](start, delta);
    if (JSON.stringify(next) === JSON.stringify(start)) return;
    place(next);
    save(next);
  };

  return { begin, step };
}
