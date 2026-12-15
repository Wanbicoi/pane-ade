import type { PaneHeaderAction } from "@pane-ade/sdk/client";
import { runPaneHandler } from "@pane-ade/ui";
import type { DiffViewSettings } from "./diff-view-settings.ts";

// @unit git.diff-view-buttons Build the buttons of a diff's pane header: reload, changes, whitespace, layout and wrap
// The buttons a diff pane and a review both carry, so each setting looks and reads the same.
// The reload and change buttons call the pane body's handlers by name.
export function diffViewActions(
  paneId: string,
  settings: DiffViewSettings,
  options: { changes: boolean },
): PaneHeaderAction[] {
  const { layout, wrap, ignoreWhitespace } = settings;
  const actions: PaneHeaderAction[] = [
    {
      id: "reload",
      label: "Read the diff again",
      icon: "refresh-cw",
      onSelect: () => runPaneHandler(paneId, "reload"),
    },
  ];
  if (options.changes) {
    actions.push(
      {
        id: "previous-change",
        label: "Previous change",
        icon: "chevron-up",
        onSelect: () => runPaneHandler(paneId, "previousChange"),
      },
      {
        id: "next-change",
        label: "Next change",
        icon: "chevron-down",
        onSelect: () => runPaneHandler(paneId, "nextChange"),
      },
    );
  }
  actions.push(
    {
      id: "ignore-whitespace",
      label: "Ignore whitespace changes",
      icon: ignoreWhitespace ? "space" : "pilcrow",
      checked: ignoreWhitespace,
      onSelect: settings.onToggleIgnoreWhitespace,
    },
    {
      id: "side-by-side",
      label: "Show side by side",
      icon: layout === "split" ? "columns-2" : "rows-2",
      checked: layout === "split",
      onSelect: settings.onToggleLayout,
    },
    {
      id: "word-wrap",
      label: "Word wrap",
      icon: wrap ? "wrap-text" : "arrow-right-to-line",
      checked: wrap,
      onSelect: settings.onToggleWrap,
    },
  );
  return actions;
}
