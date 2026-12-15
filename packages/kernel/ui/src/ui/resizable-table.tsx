import type { ComponentProps, ReactElement } from "react";
import { totalWidth } from "./column-widths.ts";
import { useColumnResize } from "./use-column-resize.ts";

// @unit ui.resizable-table Drag a table column edge to resize it
// Each header cell that ends in a ColumnResizeHandle can be dragged, or moved
// with the arrow keys on its edge. A double click on an edge gives the layout
// back to the browser. Widths live in this table's state.
export function ResizableTable({
  children,
  style,
  ...props
}: Omit<ComponentProps<"table">, "ref">): ReactElement {
  const resize = useColumnResize();
  const { widths } = resize;

  return (
    <div style={{ maxWidth: "100%", overflowX: "auto" }}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the handles inside it are the focusable separators; events delegate here */}
      <table
        {...props}
        data-resized={widths ? "" : undefined}
        style={
          widths
            ? { ...style, display: "table", tableLayout: "fixed", width: totalWidth(widths) }
            : style
        }
        onPointerDown={resize.handlePointerDown}
        onPointerMove={resize.handlePointerMove}
        onPointerUp={resize.handlePointerEnd}
        onPointerCancel={resize.handlePointerEnd}
        onKeyDown={resize.handleKeyDown}
        onDoubleClick={resize.handleDoubleClick}
      >
        {widths ? (
          <colgroup>
            {widths.map((width, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: columns have no identity beyond their position
              <col key={i} style={{ width }} />
            ))}
          </colgroup>
        ) : null}
        {children}
      </table>
    </div>
  );
}
