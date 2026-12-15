import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import type { ComponentProps, ReactElement } from "react";
import type { ButtonSize, ButtonVariant } from "./button.tsx";

// @unit ui.toggle Headless toggle button
// A button that stays pressed. It carries the `button` slot, so every button
// style applies, and a theme shows the on state by selecting
// [aria-pressed="true"] (Base UI also sets data-pressed). A caller never
// swaps the variant to show the state.
export function Toggle({
  variant = "ghost",
  size = "default",
  ...props
}: Omit<ComponentProps<typeof BaseToggle>, "variant"> & {
  variant?: ButtonVariant | "default";
  size?: ButtonSize;
}): ReactElement {
  return (
    <BaseToggle data-pane-ade-slot="button" data-variant={variant} data-size={size} {...props} />
  );
}
