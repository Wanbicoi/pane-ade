import type { ReactElement } from "react";
import type { DiffType, HunkData } from "react-diff-view";
import type { DiffLayout } from "../shared/index.ts";
import { PatchTable } from "./PatchTable.tsx";
import { usePatchView } from "./usePatchView.ts";

interface Props {
  /** The file the hunks belong to; its name picks the grammar that colours the code. */
  path: string;
  type: DiffType;
  /** The patch's hunks; show a different patch under a different `key`. */
  hunks: HunkData[];
  layout: DiffLayout;
  wrap: boolean;
  /** Reads the file as the patch's old side has it, so hidden lines can be shown; null when it has none. */
  loadBase: () => Promise<string | null>;
}

// @unit git.patch-view Draw a file's changed hunks, coloured, with the lines between them shown on request
// The patch holds only the changes and a few lines around them. A button where
// lines are hidden reads the file once and shows the lines next to the hunk
// below, a step at a time, so a long file costs only what the reader opens.
export function PatchView({ path, type, hunks, layout, wrap, loadBase }: Props): ReactElement {
  // @call git.use-patch-view Colour the hunks and show hidden lines on request
  const view = usePatchView({ path, hunks, loadBase });
  return (
    // @call git.patch-table Draw the hunks and the buttons for the hidden lines
    <PatchTable
      type={type}
      hunks={view.hunks}
      tokens={view.tokens}
      layout={layout}
      wrap={wrap}
      onExpand={view.expand}
      failure={view.failure}
    />
  );
}
