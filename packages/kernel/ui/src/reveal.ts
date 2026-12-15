import { isPaneShown, stackHolding } from "@pane-ade/core";
import { clientState } from "./active.ts";
import { mobileWorkspaceFor, showMobilePane } from "./mobile.ts";
import { reportError } from "./notifications.ts";
import { shownRoots } from "./surfaces.ts";
import { trpcMutate, trpcSend } from "./trpc.ts";

function isHiddenTab(paneId: string): boolean {
  const state = clientState();
  const roots = shownRoots(state, state.activeWorkspaceId);
  const holding = roots.find((root) => stackHolding(root, paneId) !== null);
  return holding !== undefined && !isPaneShown(holding, paneId);
}

// @unit ui.show-pane Bring a pane's tab forward without moving focus
// A pane that is an inactive tab, or sits in an inactive layout tab, has no
// visible host, so its stacks are told to activate it. A pane of another
// workspace stays where it is. A mobile view shows the pane in the workspace's
// shared mobile view and never activates a tab, so the desktop's tabs stay as
// they were. Only the shell decides that: the pane shown is the target, never a
// request's source, so revealing a mobile preview never shows it inside itself.
export function showPane(paneId: string): void {
  // @call ui.mobile-workspace-for Decide whether the shell is a mobile view
  if (mobileWorkspaceFor() !== null) {
    // @call ui.show-mobile-pane Show it in the mobile view without moving focus
    showMobilePane(paneId, { focus: false });
    return;
  }
  if (isHiddenTab(paneId)) {
    // @call ui.trpc-send Activate the pane's tab
    trpcSend("pane.activate", { paneId });
  }
}

// @unit ui.focus-here Focus a pane of the active workspace, bringing its tab forward
function focusHere(paneId: string): void {
  // @call ui.show-pane Bring the tab forward
  showPane(paneId);
  clientState().focus(paneId);
  document.querySelector(`[data-pane-host="${paneId}"]`)?.scrollIntoView({
    behavior: "smooth",
    block: "nearest",
  });
}

// @unit ui.focus-pane Focus a pane
// A mobile view shows the pane in the view of the workspace that holds it and
// never activates a workspace: the phone's place is its own, the desktop's stays.
export function focusPane(paneId: string): void {
  const state = clientState();
  // @call ui.mobile-workspace-for Decide whether the shell is a mobile view
  if (mobileWorkspaceFor() !== null) {
    // @call ui.show-mobile-pane Show it in the mobile view
    showMobilePane(paneId);
    return;
  }
  // NOTE: A dock pane belongs to no workspace and shows in every one, so it is here already.
  if ([...state.panes, ...state.surfacePanes].some((pane) => pane.id === paneId)) {
    focusHere(paneId);
    return;
  }
  const owner = Object.entries(state.panesByWorkspace).find(([, panes]) =>
    panes.some((pane) => pane.id === paneId),
  )?.[0];
  if (!owner) return;
  // @call ui.trpc-mutate Switch to the workspace that owns the pane
  trpcMutate("workspace.activate", { workspaceId: owner })
    .then(() => {
      clientState().focus(paneId);
      setTimeout(() => focusHere(paneId), 150);
    })
    .catch((error: unknown) => reportError(error, { source: "workspace.activate" }));
}
