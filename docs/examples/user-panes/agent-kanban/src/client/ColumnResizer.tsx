import { useRef } from "react";
import { COLUMN_WIDTH } from "../shared/index.ts";

const KEY_STEP = 16;

const clampWidth = (width: number): number =>
  Math.min(COLUMN_WIDTH.max, Math.max(COLUMN_WIDTH.min, Math.round(width)));

interface ColumnResizerProps {
  /** The column's current width in pixels, for the separator's value and as the drag's start. */
  width: number;
  /** Called on every step of a drag or key press, so the column follows the pointer. */
  onResize: (width: number) => void;
  /** Called once with the final width: when the pointer is released or a key is pressed. */
  onCommit: (width: number) => void;
  /** Names the column in the separator's accessible name. */
  title: string;
}

/**
 * The drag handle on a column's right edge. A pointer drag resizes it live and saves on
 * release; the arrow keys resize a focused handle by one step and save at once.
 */
export function ColumnResizer({ width, onResize, onCommit, title }: ColumnResizerProps) {
  // Where the drag began: undefined while no drag is under way.
  const drag = useRef<{ x: number; width: number } | undefined>(undefined);
  const latest = useRef(width);
  return (
    // A separator that takes focus is an interactive widget (WAI-ARIA window splitter).
    // biome-ignore lint/a11y/useSemanticElements: a vertical splitter has no native element
    <div
      data-pane-ade-slot="agent-kanban-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize column: ${title}`}
      aria-valuemin={COLUMN_WIDTH.min}
      aria-valuemax={COLUMN_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
        latest.current = width;
      }}
      onPointerMove={(event) => {
        if (drag.current === undefined) return;
        latest.current = clampWidth(drag.current.width + event.clientX - drag.current.x);
        onResize(latest.current);
      }}
      onPointerUp={() => {
        if (drag.current === undefined) return;
        drag.current = undefined;
        onCommit(latest.current);
      }}
      onKeyDown={(event) => {
        const by =
          event.key === "ArrowLeft" ? -KEY_STEP : event.key === "ArrowRight" ? KEY_STEP : 0;
        if (by === 0) return;
        event.preventDefault();
        const next = clampWidth(width + by);
        onResize(next);
        onCommit(next);
      }}
    />
  );
}
