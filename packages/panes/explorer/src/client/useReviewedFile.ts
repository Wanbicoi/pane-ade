import { parseReviewView, type ReviewMatch, reviewMatches } from "@pane-ade/contracts/git";
import { fileWorkspaceId, useClientState } from "@pane-ade/ui";

// @unit explorer.reviewed-file Read the file a review of the same range is scrolled to
// The review column records the file at its top as its view state. Undefined when no
// review shows the range, or the reader has not scrolled it yet.
export function useReviewedFile(review: ReviewMatch | undefined): string | undefined {
  return useClientState((state) => {
    if (!review) return undefined;
    const shown = state.panes.find((pane) =>
      reviewMatches(pane, fileWorkspaceId(state, pane), review),
    );
    return shown ? parseReviewView(state.views[shown.id]?.view).top : undefined;
  });
}
