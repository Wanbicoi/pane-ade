import { Button, Icon, List } from "@pane-ade/ui";
import { showMobilePane } from "@pane-ade/ui/host";
import type { ReactElement } from "react";
import { MobilePaneRow } from "./MobilePaneRow.tsx";
import type { PaneGroup } from "./usePaneGroups.ts";

interface Props {
  shownPaneId: string | null;
  groups: readonly PaneGroup[];
  onClose: () => void;
}

// @unit client.mobile-all-panes List every pane the client knows, grouped by where it lives, and show one
// A full-screen sheet over the pane: the phone's workspace first, then each
// other workspace, then the dock. A pane of another workspace moves the phone
// there. Choosing a pane shows it and closes the sheet.
export function MobileAllPanes({ shownPaneId, groups, onClose }: Props): ReactElement {
  return (
    <div data-pane-ade-slot="mobile-sheet" role="dialog" aria-label="All panes">
      <header data-pane-ade-slot="mobile-sheet-header">
        <h2 data-pane-ade-slot="mobile-sheet-title">All panes</h2>
        <Button
          variant="ghost"
          size="icon"
          title="Close"
          aria-label="Close the list"
          onClick={onClose}
        >
          <Icon name="x" />
        </Button>
      </header>
      {groups.map((group) => (
        <section key={group.key}>
          <h3 data-pane-ade-slot="mobile-group">{group.title}</h3>
          <List>
            {group.panes.map((pane) => (
              // @call client.mobile-pane-row One row per pane
              <MobilePaneRow
                key={pane.id}
                pane={pane}
                active={pane.id === shownPaneId}
                onShow={() => {
                  // @call ui.show-mobile-pane Show the pane in this view
                  showMobilePane(pane.id);
                  onClose();
                }}
              />
            ))}
          </List>
        </section>
      ))}
    </div>
  );
}
