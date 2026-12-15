import type { ComponentProps, ReactElement } from "react";

// @unit ui.card Headless card primitives
// Structural containers only. No colors, borders, or padding.
export function Card({ ...props }: ComponentProps<"div">): ReactElement {
  return <div data-pane-ade-slot="card" {...props} />;
}

export function CardHeader({ ...props }: ComponentProps<"div">): ReactElement {
  return <div data-pane-ade-slot="card-header" {...props} />;
}

export function CardBody({ ...props }: ComponentProps<"div">): ReactElement {
  return <div data-pane-ade-slot="card-body" {...props} />;
}
