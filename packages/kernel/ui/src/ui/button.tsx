import { Button as BaseButton } from "@base-ui/react/button";
import type { ComponentProps, ReactElement } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive" | "outline";
export type ButtonSize = "xs" | "default" | "icon";

// @unit ui.button Headless button
// Renders a Base UI button with no visual styles. Visuals come only
// from custom CSS targeting data-pane-ade-slot and data-variant.
export function Button({
  variant = "default",
  size = "default",
  ...props
}: Omit<ComponentProps<typeof BaseButton>, "variant"> & {
  variant?: ButtonVariant | "default";
  size?: ButtonSize;
}): ReactElement {
  return (
    <BaseButton data-pane-ade-slot="button" data-variant={variant} data-size={size} {...props} />
  );
}
