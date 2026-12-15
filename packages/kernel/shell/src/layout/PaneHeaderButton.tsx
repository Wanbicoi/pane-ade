import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { HeaderItem } from "./pane-header-items.ts";

interface Props {
  item: HeaderItem;
}

// One header button, shown inline with its label as its accessible name.
export function PaneHeaderButton({ item }: Props): ReactElement {
  return (
    <Button
      variant="ghost"
      size="icon"
      title={item.label}
      aria-label={item.label}
      aria-pressed={item.checked}
      disabled={item.disabled}
      onClick={item.onSelect}
    >
      <Icon name={item.icon} />
    </Button>
  );
}
