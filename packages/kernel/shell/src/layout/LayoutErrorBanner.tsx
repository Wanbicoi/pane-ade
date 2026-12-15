import { trpcSend } from "@pane-ade/ui";
import type { LayoutError } from "@pane-ade/ui/host";
import type { ReactElement } from "react";

interface Props {
  error: LayoutError;
}

// @unit client.layout-error-banner Offer the reset for a surface whose stored layout cannot be read
// The message from the server names the workspace and says a reset
// recovers it; the button is that recovery (a workspace surface's id is its workspace's id).
// The next push of the surface clears the banner, so it needs no local dismissal state.
export function LayoutErrorBanner({ error }: Props): ReactElement {
  return (
    <div data-pane-ade-slot="layout-error" role="alert">
      <p>{error.message}</p>
      <button
        type="button"
        data-pane-ade-slot="button"
        data-variant="ghost"
        onClick={() => trpcSend("layout.reset", { workspaceId: error.surfaceId })}
      >
        Reset layout
      </button>
    </div>
  );
}
