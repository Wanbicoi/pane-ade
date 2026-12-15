import type { ReactElement } from "react";

export const UNKNOWN_PANE_ICON = "puzzle";

// @unit client.unknown-pane Show a placeholder for a pane type no pane provides
export function UnknownPane({ type }: { type: string }): ReactElement {
  return (
    <div data-pane-ade-slot="unknown-pane">
      <div data-pane-ade-slot="unknown-inner">
        <p data-pane-ade-slot="unknown-title">unsupported pane type: {type}</p>
        <p data-pane-ade-slot="unknown-hint">
          The pane package that provided this pane is not installed. Its layout entry is kept so it
          can be restored later.
        </p>
      </div>
    </div>
  );
}
