import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import type { ComponentProps, ReactElement } from "react";

// @unit ui.checkbox Headless checkbox
// Renders a Base UI checkbox with no visual styles. A theme draws the box from
// data-pane-ade-slot="checkbox" and its state from data-checked, data-unchecked,
// data-indeterminate and data-disabled. Give it an accessible name with aria-label.
export function Checkbox(props: ComponentProps<typeof BaseCheckbox.Root>): ReactElement {
  return <BaseCheckbox.Root data-pane-ade-slot="checkbox" {...props} />;
}
