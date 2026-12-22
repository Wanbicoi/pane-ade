import type { ReactElement } from "react";
import { Button } from "./button.tsx";

interface Props {
  /** Whether the block the line guides is open. */
  open: boolean;
  /** Names what the line folds, e.g. "section"; the label reads "Fold this section". */
  name: string;
  onToggle: () => void;
}

// @unit ui.guide-line Fold or open a block from its indent line
// The line is a button on the block's left edge, so it folds the block from the pointer and from
// the keyboard alike. Its parent must be positioned; the theme draws the line along its left edge.
export function GuideLine({ open, name, onToggle }: Props): ReactElement {
  return (
    <Button
      data-pane-ade-slot="guide-line"
      variant="ghost"
      aria-label={open ? `Fold this ${name}` : `Open this ${name}`}
      aria-expanded={open}
      onClick={onToggle}
    />
  );
}
