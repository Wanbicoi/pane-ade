import type { ComponentProps, ReactElement } from "react";

export type BadgeVariant =
  | "default"
  | "primary"
  | "neutral"
  | "success"
  | "warning"
  | "danger"
  | "muted";

// @unit ui.badge Headless badge
export function Badge({
  variant = "default",
  ...props
}: ComponentProps<"span"> & { variant?: BadgeVariant }): ReactElement {
  return <span data-pane-ade-slot="badge" data-variant={variant} {...props} />;
}
