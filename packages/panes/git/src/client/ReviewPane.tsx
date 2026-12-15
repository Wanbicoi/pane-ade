import { parsePaneConfig } from "@pane-ade/sdk";
import {
  type Pane,
  selectedRangeIn,
  useFileWorkspaceId,
  usePaneHandlers,
  useSelectionSource,
} from "@pane-ade/ui";
import { type ReactElement, useRef, useState } from "react";
import { reviewPaneDefinition } from "../shared/index.ts";
import { type DiffViewSettings, diffViewSettings } from "./diff-view-settings.ts";
import { ReviewAll } from "./ReviewAll.tsx";
import { ReviewView } from "./ReviewView.tsx";
import { reviewSelection } from "./review-selection.ts";
import { useReviewChanges } from "./useReviewChanges.ts";
import { useReviewTop } from "./useReviewTop.ts";

interface LoadedReviewProps {
  paneId: string;
  workspaceId: string;
  root: string | null;
  range: string;
  focus: string | null;
  focusAt: number | undefined;
  view: DiffViewSettings;
}

// @unit git.review-loaded Show the files a range changes, one diff after another
function LoadedReview({
  paneId,
  workspaceId,
  root,
  range,
  focus,
  focusAt,
  view,
}: LoadedReviewProps): ReactElement {
  // @call git.use-review-changes Load the files the range changes
  // The list and every section read again when the counter moves.
  const [refresh, setRefresh] = useState(0);
  const list = useReviewChanges(workspaceId, range, root, refresh);
  const columnRef = useRef<HTMLDivElement>(null);
  // @call ui.selection-source Cite a selection by its file, lines and range
  useSelectionSource(paneId, () => {
    const column = columnRef.current;
    // @call ui.selected-range Read the text selected in the review column
    const selected = column ? selectedRangeIn(column) : undefined;
    // @call git.review-selection Read the file and lines the selection covers
    return selected ? reviewSelection(selected, { range, root }) : undefined;
  });
  // The pane header's reload button reads the range again.
  usePaneHandlers(paneId, { reload: () => setRefresh((count) => count + 1) });
  const changes = list.kind === "ready" ? list.changes : [];
  // @call git.use-review-top Tell an explorer on the range which file the reader is at
  const columnProps = useReviewTop({ paneId, askedAt: focusAt });
  return (
    // @call git.review-view Render the range and its files
    <ReviewView
      list={list}
      body={
        // @call git.review-all Show every file's diff in one column
        <ReviewAll
          workspaceId={workspaceId}
          root={root}
          range={range}
          changes={changes}
          selected={focus}
          askedAt={focusAt}
          view={view}
          refresh={refresh}
          columnRef={columnRef}
          columnProps={columnProps}
        />
      }
    />
  );
}

interface Props {
  pane: Pane;
}

// @unit git.pane-review Review every file a revision range changes
// The files a range changes, each with its diff, in one scrolling column. It has
// no file list of its own: an explorer on the same range is the list, and opening
// one of its files sets `focus`, which scrolls here. The review is keyed by
// workspace, root and range, so a new range starts from a fresh list.
export function ReviewPane({ pane }: Props): ReactElement {
  const config = parsePaneConfig(reviewPaneDefinition, pane.config);
  const { range, focus, focusAt } = config;
  // @call ui.use-file-workspace-id Read the workspace a pane's files belong to
  const paneWorkspaceId = useFileWorkspaceId(pane);
  const workspaceId = config.workspaceId ?? paneWorkspaceId;
  const root = config.root ?? null;
  // @call git.diff-view-settings Read the layout, wrap and whitespace choices
  const view = diffViewSettings(pane.id, config);
  if (!workspaceId || !range) {
    return (
      // @call git.review-view Say what the review is missing
      <ReviewView
        list={{ kind: "error", message: "a review needs a workspace and a range" }}
        body={null}
      />
    );
  }
  // @call git.review-loaded Load and show the range's files
  return (
    <LoadedReview
      key={`${workspaceId}\n${root ?? ""}\n${range}`}
      paneId={pane.id}
      workspaceId={workspaceId}
      root={root}
      range={range}
      focus={focus ?? null}
      focusAt={focusAt}
      view={view}
    />
  );
}
