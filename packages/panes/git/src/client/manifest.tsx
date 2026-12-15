import { parsePaneConfig } from "@pane-ade/sdk";
import type { ClientContext, ClientManifest, Opener, PaneView } from "@pane-ade/sdk/client";
import { clientState, fileWorkspaceId, type Pane } from "@pane-ade/ui";
import { REVIEW_PANE_TYPE, reviewMatches } from "../shared/contract/index.ts";
import {
  type DiffPaneConfig,
  diffPaneDefinition,
  gitManifest,
  reviewPaneDefinition,
} from "../shared/index.ts";
import { DiffPane } from "./DiffPane.tsx";
import { diffHeader, useReviewHeader } from "./git-header.ts";
import { ReviewPane } from "./ReviewPane.tsx";

function diffTitle(pane: Pane): string {
  const { path, against } = parsePaneConfig(diffPaneDefinition, pane.config);
  if (!path) return "diff";
  const name = path.split("/").pop() ?? path;
  if (!against) return `${name} (diff)`;
  return `${against.split("/").pop() ?? against} ↔ ${name} (diff)`;
}

function reviewTitle(pane: Pane): string {
  const { range } = parsePaneConfig(reviewPaneDefinition, pane.config);
  return range ? `review ${range}` : "review";
}

// @unit git.pane-diff Git diff pane #pane
// Shows one file's changes. Its server half also serves the changed-file
// list other panes ask for.
const diffView: PaneView = {
  // @call git.open-diff Open a file's diff from another pane
  // @call git.diff-pane See what changed in a file between HEAD and the working tree
  // @call git.trpc-router Read file diffs over RPC
  // @call git.create-service List changed files for other panes
  icon: "file-diff",
  title: diffTitle,
  View: ({ pane }) => <DiffPane pane={pane} />,
};

// @unit git.pane-review-view Git review pane #pane
// Shows every file a revision range changes.
const reviewView: PaneView = {
  // @call git.pane-review Review the files a range changes
  icon: "file-diff",
  title: reviewTitle,
  View: ({ pane }) => <ReviewPane pane={pane} />,
};

// @unit git.open-diff Claim a file open that asks for its diff
// Claims requests with the `diff` view, so a pane that wants to show a
// file's changes (the explorer's changes view) never names git: it asks for
// that view and whichever pane owns diffs answers. A diff pane that shows
// the same file and range is revealed; any diff pane may be retargeted (diffs
// are read-only, so there is no draft to guard). When a review is already open
// on the request's range, the file is shown there instead: the review scrolls to
// it, so one explorer on a range drives a review column and its single diffs.
const diffOpener: Opener = {
  kinds: ["file"],
  view: "diff",
  open(_target, request) {
    const {
      workspaceId,
      root: askedRoot,
      path,
      range: asked,
    } = parsePaneConfig(diffPaneDefinition, request.view?.data);
    const root = askedRoot ?? null;
    const range = typeof asked === "string" ? asked : null;
    if (!workspaceId || !path) throw new Error("a diff view needs a workspace and a path");
    const review =
      range === null ? null : { workspaceId, ...(root !== null ? { root } : {}), range };
    const matches = (pane: Pane): boolean =>
      review !== null && reviewMatches(pane, fileWorkspaceId(clientState(), pane), review);
    if (review !== null && clientState().panes.some(matches)) {
      return {
        type: REVIEW_PANE_TYPE,
        config: {
          workspaceId,
          ...(root !== null ? { root } : {}),
          range: review.range,
          focus: path,
          focusAt: Date.now(),
        },
        isSame: matches,
      };
    }
    const config = {
      workspaceId,
      path,
      ...(root !== null ? { root } : {}),
      ...(range !== null ? { range } : {}),
    } satisfies DiffPaneConfig;
    return {
      type: "diff",
      config,
      isSame: (pane) => {
        const shown = parsePaneConfig(diffPaneDefinition, pane.config);
        return (
          shown.workspaceId === workspaceId &&
          (shown.root ?? null) === root &&
          shown.path === path &&
          (shown.range ?? null) === range
        );
      },
    };
  },
};

// @unit git.client Contribute the git diff and review pane UI
export const gitClientManifest: ClientManifest = {
  ...gitManifest,
  views: { diff: diffView, review: reviewView },
  paneHeader: { diff: diffHeader, review: useReviewHeader },
  activate(ctx: ClientContext) {
    ctx.registerOpener(diffOpener);
  },
};
