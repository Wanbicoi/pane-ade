import type { MobileView } from "@pane-ade/core/mobile-view";
import { Button, Icon, runCommand, useClient } from "@pane-ade/ui";
import { updateMobileView } from "@pane-ade/ui/host";
import type { ReactElement } from "react";

interface Props {
  workspaceId: string | null;
  view: MobileView;
  onAll: () => void;
}

// @unit client.mobile-nav Render the row below the pane: back, forward, all panes, search
// Everything a thumb reaches: the history walks with the arrows; the other
// buttons open the full pane list and the palette.
export function MobileNav({ workspaceId, view, onAll }: Props): ReactElement {
  const runtime = useClient();
  const palette = runtime.commandMeta.find((meta) => meta.toolbar === "palette");
  return (
    <nav data-pane-ade-slot="mobile-bar" aria-label="Mobile navigation">
      <Button
        variant="ghost"
        size="icon"
        title="Back"
        aria-label="Back"
        disabled={view.index <= 0}
        // @call ui.mobile-update Go back one stop in the shared view
        onClick={() => updateMobileView(workspaceId, { kind: "back" })}
      >
        <Icon name="arrow-left" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        title="Forward"
        aria-label="Forward"
        disabled={view.index >= view.history.length - 1}
        // @call ui.mobile-update Go forward one stop in the shared view
        onClick={() => updateMobileView(workspaceId, { kind: "forward" })}
      >
        <Icon name="arrow-right" />
      </Button>
      <Button variant="ghost" size="icon" title="All panes" aria-label="All panes" onClick={onAll}>
        <Icon name="list" />
      </Button>
      {palette && (
        <Button
          variant="ghost"
          size="icon"
          title={palette.title}
          aria-label={palette.title}
          onClick={() => runCommand(palette.id)}
        >
          <Icon name="search" />
        </Button>
      )}
    </nav>
  );
}
