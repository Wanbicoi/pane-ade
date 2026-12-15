import { DIFF_VIEW, type DiffTarget } from "@pane-ade/contracts/git";
import { workbench } from "@pane-ade/ui";
import { type ExplorerEntry, isExpandableKind } from "../shared/index.ts";

interface OpenExplorerEntryOptions {
  diff?: DiffTarget;
}

// @unit explorer.open-entry Open a file row through the kernel
// Opens each file as a tab of the outermost stack, so browsing many files
// keeps them all without a new split each time; a file already open is revealed.
// Focus stays in the tree, so browsing with the arrow keys continues after a
// file opens. A folder, including one behind a symlink, is expanded instead; a
// broken link opens nothing.
export function openExplorerEntry(
  entry: ExplorerEntry,
  options: OpenExplorerEntryOptions = {},
): void {
  if (isExpandableKind(entry.kind) || entry.kind === "symlink-broken") return;
  // @call ui.open Open the file as an outer tab, or show the diff in a change view
  void workbench.open({
    target: { kind: "file", path: entry.path },
    placement: "tab",
    focus: false,
    ...(options.diff ? { view: { id: DIFF_VIEW, data: options.diff } } : {}),
  });
}
