import type { ComponentProps, ReactElement } from "react";

interface ListItemProps extends ComponentProps<"li"> {
  /** The current row (the focused pane, the active workspace): `aria-current="true"`. */
  active?: boolean;
}

// @unit ui.list-item Headless list row
// The row shell: a flex line holding a ListItemButton and trailing actions.
// A pane adds its own `data-state` and puts its content in its own slots.
export function ListItem({ active, ...props }: ListItemProps): ReactElement {
  return <li data-pane-ade-slot="list-item" aria-current={active || undefined} {...props} />;
}
