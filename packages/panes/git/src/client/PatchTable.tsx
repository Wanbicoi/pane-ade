import { Button } from "@pane-ade/ui";
import type { ReactElement } from "react";
import {
  Decoration,
  Diff,
  type DiffType,
  getCollapsedLinesCountBetween,
  Hunk,
  type HunkData,
  type HunkTokens,
  type RenderToken,
} from "react-diff-view";
import type { DiffLayout } from "../shared/index.ts";

/** How many hidden lines one click shows, the ones next to the hunk below them. */
export const EXPAND_STEP = 100;

/** Draws a coloured stretch as a `patch-token` that carries its token name for the theme; every other token is drawn as it comes. */
const renderToken: RenderToken = (token, defaultRender, index) => {
  if (token.type !== "syntax") return defaultRender(token, index);
  return (
    <span key={index} data-pane-ade-slot="patch-token" data-token={token.properties?.token}>
      {token.children?.map((child, at) => renderToken(child, defaultRender, at))}
    </span>
  );
};

interface Props {
  type: DiffType;
  hunks: HunkData[];
  /** Colours and changed-word marks for the hunks' lines; null draws them plain. */
  tokens: HunkTokens | null;
  layout: DiffLayout;
  wrap: boolean;
  /** Called when the reader asks for the lines hidden above `next`, below `previous`. */
  onExpand: (previous: HunkData | null, next: HunkData) => void;
  /** Why the hidden lines could not be shown; null when nothing failed. */
  failure: string | null;
}

// @unit git.patch-table Draw hunks as a table, with a button where lines between them are hidden
// Presentational half of the patch view, split out so a patch draws without the
// effects that colour it and read the lines it leaves out.
export function PatchTable({
  type,
  hunks,
  tokens,
  layout,
  wrap,
  onExpand,
  failure,
}: Props): ReactElement {
  return (
    <div data-pane-ade-slot="patch-diff" data-wrap={wrap || undefined}>
      <Diff
        viewType={layout === "split" ? "split" : "unified"}
        diffType={type}
        hunks={hunks}
        tokens={tokens}
        renderToken={renderToken}
      >
        {(list) =>
          list.flatMap((hunk, at) => {
            const previous = list[at - 1] ?? null;
            const hidden = getCollapsedLinesCountBetween(previous, hunk);
            const row = <Hunk key={`hunk-${hunk.content}`} hunk={hunk} />;
            if (hidden <= 0) return [row];
            const label =
              hidden <= EXPAND_STEP
                ? `Show ${hidden} hidden ${hidden === 1 ? "line" : "lines"}`
                : `Show ${EXPAND_STEP} of ${hidden} hidden lines`;
            return [
              <Decoration key={`gap-${hunk.content}`}>
                <div data-pane-ade-slot="patch-expand">
                  <Button variant="ghost" size="xs" onClick={() => onExpand(previous, hunk)}>
                    {label}
                  </Button>
                </div>
              </Decoration>,
              row,
            ];
          })
        }
      </Diff>
      {failure === null ? null : (
        <p data-pane-ade-slot="error-message" role="alert">
          {failure}
        </p>
      )}
    </div>
  );
}
