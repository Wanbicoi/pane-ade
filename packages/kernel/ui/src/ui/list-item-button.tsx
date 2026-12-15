import { Button as BaseButton } from "@base-ui/react/button";
import type { ComponentProps, ReactElement } from "react";

// @unit ui.list-item-button Headless main click target of a list row
// Fills the row beside its trailing actions; the button chrome is reset
// structurally.
export function ListItemButton({ ...props }: ComponentProps<typeof BaseButton>): ReactElement {
  return <BaseButton data-pane-ade-slot="list-item-button" {...props} />;
}
