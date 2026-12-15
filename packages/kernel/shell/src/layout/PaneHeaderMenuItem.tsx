import { DropdownMenuCheckboxItem, DropdownMenuItem, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { HeaderItem } from "./pane-header-items.ts";

interface Props {
  item: HeaderItem;
}

// One entry of the `...` menu: a checkable item when the pane's action sets `checked`. The icon
// sits in its own box, so a checked item can paint it like a pressed header button.
export function PaneHeaderMenuItem({ item }: Props): ReactElement {
  const icon = (
    <span data-pane-ade-slot="menu-item-icon" aria-hidden="true">
      <Icon name={item.icon} />
    </span>
  );
  if (item.checked !== undefined) {
    return (
      <DropdownMenuCheckboxItem
        checked={item.checked}
        disabled={item.disabled}
        onCheckedChange={item.onSelect}
      >
        {icon}
        {item.label}
      </DropdownMenuCheckboxItem>
    );
  }
  return (
    <DropdownMenuItem disabled={item.disabled} onClick={item.onSelect}>
      {icon}
      {item.label}
    </DropdownMenuItem>
  );
}
