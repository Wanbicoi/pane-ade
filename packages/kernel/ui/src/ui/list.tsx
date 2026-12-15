import type { ComponentProps, ReactElement } from "react";

// @unit ui.list Headless list
// A column of rows. Layout only; a theme styles the `list` slot.
export function List({ ...props }: ComponentProps<"ul">): ReactElement {
  return <ul data-pane-ade-slot="list" {...props} />;
}
