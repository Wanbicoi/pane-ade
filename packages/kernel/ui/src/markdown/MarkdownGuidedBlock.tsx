import { type ComponentProps, createElement, type ReactElement, useState } from "react";
import { GuideLine } from "../ui/guide-line.tsx";

interface Props extends ComponentProps<"section"> {
  /** The element to render: a heading's section, or a list nested in an item. */
  as: "section" | "ul" | "ol";
  node?: unknown;
}

// @unit ui.markdown-guide-collapse Fold a section or nested list from its indent line
// The theme hides the line on a block that draws no guide.
export function MarkdownGuidedBlock({ as, node: _node, children, ...props }: Props): ReactElement {
  const [folded, setFolded] = useState(false);
  // @call ui.guide-line The block's indent line folds and opens it
  const guide = (
    <GuideLine
      open={!folded}
      name={as === "section" ? "section" : "list"}
      onToggle={() => setFolded((value) => !value)}
    />
  );
  return createElement(as, { ...props, "data-folded": folded ? "true" : "false" }, guide, children);
}
