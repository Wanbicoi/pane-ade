import { REVIEW_PANE_TYPE, type ReviewTarget } from "@pane-ade/contracts/git";
import { clientState, reportError, shellWorkspaceId, trpcMutate, workbench } from "@pane-ade/ui";

const DEFAULT_RANGE = "HEAD";

// @unit explorer.review-command Ask for a git revision range and open a review of it
// The prompt is the shell search as a text box, suggesting `HEAD` (the
// uncommitted work) while empty. Any git form works: `HEAD~3`, `main...HEAD`
// for a branch, `A..B` for two commits. The review is an explorer listing the
// range's files with git's review column beside it: opening a file in the
// explorer scrolls the column to it. The pair is one nested tab of the focused
// pane's stack, named for the range, so the agent chat that asked for it stays a
// click away. A new explorer keeps the ordinary tree, and each range gets its own pair.
export async function reviewChanges(): Promise<void> {
  const workspaceId = shellWorkspaceId(clientState());
  if (!workspaceId) return;
  // @call ui.pick Ask for the range as free text
  const chosen = await workbench.pick({
    kind: "name",
    options: {
      default: DEFAULT_RANGE,
      placeholder: `revision or range: HEAD~3, main...HEAD, A..B (empty keeps “${DEFAULT_RANGE}”)`,
    },
  });
  if (!chosen) return;
  const typed = typeof chosen.value === "string" ? chosen.value.trim() : "";
  const range = typed === "" ? DEFAULT_RANGE : typed;
  const review: ReviewTarget = { workspaceId, range };

  const focusedPaneId = clientState().focusedPaneId;
  // @call ui.open Open an explorer on the range as a tab of the focused pane's stack
  const explorer = await workbench.open({
    target: { kind: "pane", type: "explorer", config: { range } },
    placement: "tab",
    duplicate: true,
    ...(focusedPaneId ? { from: { paneId: focusedPaneId } } : {}),
  });
  if (!explorer.ok) return;
  // @call ui.open Open the review column as the explorer's next tab, without taking focus
  const column = await workbench.open({
    target: { kind: "pane", type: REVIEW_PANE_TYPE, config: { ...review } },
    placement: "tab",
    duplicate: true,
    focus: false,
    ...(explorer.paneId ? { from: { paneId: explorer.paneId } } : {}),
  });
  if (!column.ok || !explorer.paneId || !column.paneId) return;
  try {
    // @call ui.trpc-mutate Nest the column beside the explorer in one layout tab
    await trpcMutate("pane.move", {
      paneId: column.paneId,
      targetId: explorer.paneId,
      zone: "nest",
    });
    // @call ui.trpc-mutate Name the layout tab for the range
    await trpcMutate("pane.renameLayoutTab", {
      paneId: explorer.paneId,
      title: `Review: ${range}`,
    });
  } catch (error) {
    // @call ui.report-error Say that the pair stayed as two tabs
    reportError(error, { source: "explorer.review" });
  }
}
