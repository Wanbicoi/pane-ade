import { clampFloatGeometry, type FloatGeometry, type FloatSurface } from "@pane-ade/core";

/** A pointer's distance from where a gesture began, in CSS px. */
export interface PointerDelta {
  x: number;
  y: number;
}

// @unit client.float-drag-geometry Move a floating window by a pointer distance
// The window keeps its size; the center offset follows the pointer, kept within the bounds.
export function dragFloatGeometry(start: FloatGeometry, delta: PointerDelta): FloatGeometry {
  return clampFloatGeometry({ ...start, dx: start.dx + delta.x, dy: start.dy + delta.y });
}

// @unit client.float-resize-geometry Resize a floating window from its bottom-right grip by a pointer distance
// The window is placed by its center, so growing by a distance moves the center by half of it:
// the top-left corner stays put and the grip stays under the pointer. A size held at a bound
// shifts the center only by what the size really changed.
export function resizeFloatGeometry(start: FloatGeometry, delta: PointerDelta): FloatGeometry {
  const size = clampFloatGeometry({
    ...start,
    width: start.width + delta.x,
    height: start.height + delta.y,
  });
  return clampFloatGeometry({
    dx: start.dx + (size.width - start.width) / 2,
    dy: start.dy + (size.height - start.height) / 2,
    width: size.width,
    height: size.height,
  });
}

// @unit client.float-needs-raise Tell whether a press in a window must raise it
// The floats are listed back to front, so a window raises unless it is already the last one.
export function needsRaise(floats: readonly FloatSurface[], id: string): boolean {
  const top = floats.at(-1);
  return top !== undefined && top.id !== id;
}

/** A keyboard step, in CSS px; Shift takes the large one. */
const FLOAT_KEY_STEP = 8;
const FLOAT_KEY_STEP_LARGE = 32;

const KEY_DIRECTION: ReadonlyMap<string, PointerDelta> = new Map([
  ["ArrowLeft", { x: -1, y: 0 }],
  ["ArrowRight", { x: 1, y: 0 }],
  ["ArrowUp", { x: 0, y: -1 }],
  ["ArrowDown", { x: 0, y: 1 }],
]);

// @unit client.float-key-delta Map an arrow key to the distance a window moves or grows by
// Null for any other key. The same distance serves a move and a resize, as the same pointer distance does.
export function floatKeyDelta(key: string, modifiers: { shift: boolean }): PointerDelta | null {
  const direction = KEY_DIRECTION.get(key);
  if (direction === undefined) return null;
  const step = modifiers.shift ? FLOAT_KEY_STEP_LARGE : FLOAT_KEY_STEP;
  return { x: direction.x * step, y: direction.y * step };
}
