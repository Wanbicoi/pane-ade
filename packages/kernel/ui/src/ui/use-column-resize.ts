import { type KeyboardEvent, type MouseEvent, type PointerEvent, useRef, useState } from "react";
import { KEY_STEP, KEY_STEP_LARGE, resizeColumn } from "./column-widths.ts";

export const COLUMN_RESIZE_SLOT = "column-resize";

interface Drag {
  index: number;
  startX: number;
  base: readonly number[];
}

/** The handle under an event and its column, or undefined when the event came from elsewhere. */
function handleOf(target: EventTarget): { index: number; row: HTMLTableRowElement } | undefined {
  if (!(target instanceof Element)) return undefined;
  const handle = target.closest(`[data-pane-ade-slot="${COLUMN_RESIZE_SLOT}"]`);
  const cell = handle?.closest("th");
  const row = cell?.parentElement;
  if (!cell || !(row instanceof HTMLTableRowElement)) return undefined;
  return { index: cell.cellIndex, row };
}

function measure(row: HTMLTableRowElement): readonly number[] {
  return Array.from(row.cells, (cell) => cell.getBoundingClientRect().width);
}

interface ColumnResize {
  /** Frozen column widths once a column has been dragged; undefined while the browser lays out. */
  widths: readonly number[] | undefined;
  handlePointerDown: (event: PointerEvent<HTMLTableElement>) => void;
  handlePointerMove: (event: PointerEvent<HTMLTableElement>) => void;
  handlePointerEnd: () => void;
  handleKeyDown: (event: KeyboardEvent<HTMLTableElement>) => void;
  handleDoubleClick: (event: MouseEvent<HTMLTableElement>) => void;
}

/**
 * Drag, key and reset handling for the column edges of one table. The first drag freezes every
 * column at its measured width, so only the dragged one moves.
 */
export function useColumnResize(): ColumnResize {
  const [widths, setWidths] = useState<readonly number[] | undefined>(undefined);
  const drag = useRef<Drag | undefined>(undefined);

  return {
    widths,
    handlePointerDown(event) {
      const hit = handleOf(event.target);
      if (!hit || event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag.current = { index: hit.index, startX: event.clientX, base: widths ?? measure(hit.row) };
    },
    handlePointerMove(event) {
      const active = drag.current;
      if (!active) return;
      const start = active.base[active.index] ?? 0;
      setWidths(resizeColumn(active.base, active.index, start + event.clientX - active.startX));
    },
    handlePointerEnd() {
      drag.current = undefined;
    },
    handleKeyDown(event) {
      const hit = handleOf(event.target);
      if (!hit || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      const base = widths ?? measure(hit.row);
      const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
      const delta = event.key === "ArrowRight" ? step : -step;
      setWidths(resizeColumn(base, hit.index, (base[hit.index] ?? 0) + delta));
    },
    handleDoubleClick(event) {
      if (handleOf(event.target)) setWidths(undefined);
    },
  };
}
