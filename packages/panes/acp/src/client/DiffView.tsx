import type { ReactElement } from "react";
import { foldUnchanged, lineDiff } from "./line-diff.ts";

interface Props {
  path: string;
  /** Null when the file is new. */
  oldText: string | null;
  newText: string;
}

const MARK = { add: "+ ", remove: "- ", same: "  " } as const;

// @unit acp.diff-view Show what an edit changed, line by line
// The agent sends whole before-and-after texts, not a patch, so the view compares them: the
// lines both share stay as muted context, a long run of them folds into one line, and what
// went and what came are marked. The counts shown elsewhere come from the same comparison.
export function DiffView({ path, oldText, newText }: Props): ReactElement {
  // @call acp.line-diff Compare the two texts
  const lines = foldUnchanged(lineDiff(oldText, newText));
  return (
    <section data-pane-ade-slot="acp-diff" aria-label={`Changes to ${path}`}>
      <div data-pane-ade-slot="acp-tool-title">{path}</div>
      {lines.map((line, index) => (
        // NOTE: The lines have no identity of their own and never reorder.
        // biome-ignore lint/suspicious/noArrayIndexKey: positional text, rendered once
        <div key={index} data-pane-ade-slot="acp-diff-line" data-op={line.op}>
          {line.op === "gap" ? `⋯ ${line.hidden} unchanged lines` : `${MARK[line.op]}${line.text}`}
        </div>
      ))}
    </section>
  );
}
