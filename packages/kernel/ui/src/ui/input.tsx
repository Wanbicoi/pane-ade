import { Input as BaseInput } from "@base-ui/react/input";
import type { ComponentProps, ReactElement } from "react";

// @unit ui.input Headless text input
// Renders a Base UI input with no visual styles. Visuals come only from
// custom CSS targeting data-pane-ade-slot="input". Give it an accessible
// name with aria-label or a label element (RC-31).
export function Input(props: ComponentProps<typeof BaseInput>): ReactElement {
  return <BaseInput data-pane-ade-slot="input" {...props} />;
}
