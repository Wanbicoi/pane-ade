import type { ReactElement } from "react";

// The rule between the pane's own buttons and the chrome buttons. Decorative, so hidden from assistive tech.
export function PaneHeaderSeparator(): ReactElement {
  return <span data-pane-ade-slot="pane-actions-separator" aria-hidden="true" />;
}
