import type { ReactElement } from "react";
import { COLUMN_RESIZE_SLOT } from "./use-column-resize.ts";

// A focusable separator is a column edge: the lint rules ask for an <hr> and a value, but the
// cell knows neither the width the table measures at drag time nor a way to be an <hr>.
const COLUMN_EDGE = {
  role: "separator",
  "aria-orientation": "vertical",
  "aria-label": "Resize column",
  tabIndex: 0,
  "data-pane-ade-slot": COLUMN_RESIZE_SLOT,
} as const;

/** The edge of a header cell that resizes its column in a ResizableTable. Put it last in a `<th>`. */
export function ColumnResizeHandle(): ReactElement {
  return <span {...COLUMN_EDGE} />;
}
