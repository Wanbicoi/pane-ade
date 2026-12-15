import { useClient } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { SelectionToolbarView } from "./SelectionToolbarView.tsx";
import { selectionCommands } from "./toolbar-state.ts";
import { useSelectionToolbar } from "./useSelectionToolbar.ts";

interface Props {
  /** A phone shows the toolbar as a sheet along the bottom, below the system's own text menu. */
  sheet: boolean;
}

// @unit client.selection-toolbar Offer the selection actions for the text selected in a pane
// One button per command that declares a `selection` placement, below the
// selection on a desktop and as a bottom sheet on a phone. An action that asks
// for a note opens the note box in its place.
export function SelectionToolbar({ sheet }: Props): ReactElement | null {
  const runtime = useClient();
  // @call client.selection-toolbar-state Follow the panes' selection
  const toolbar = useSelectionToolbar();
  const actions = selectionCommands(runtime.commandMeta);
  if (toolbar.state.kind === "hidden" || actions.length === 0) return null;
  return (
    // @call client.selection-toolbar-view Draw the actions or the note box
    <SelectionToolbarView
      sheet={sheet}
      state={toolbar.state}
      actions={actions}
      onChoose={toolbar.choose}
      onSubmit={toolbar.submit}
      onCancel={toolbar.close}
    />
  );
}
