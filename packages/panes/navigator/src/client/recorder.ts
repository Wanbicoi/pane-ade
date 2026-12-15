import { clientState, subscribeClient } from "@pane-ade/ui";
import { openPane } from "./open-pane.ts";
import { nextPlace, type Signatures } from "./place.ts";
import { useNavigator } from "./state.ts";

// @unit navigator.start-recording Watch where the user is and add each new place to the history
// It runs from the client's start, not from the navigator pane being open, so Back and
// Forward work with no navigator on screen. A change is recorded at once, except a small
// cursor move in the same file, which folds into the current stop. A focused pane
// that was open on the desktop and is gone from every workspace and the dock was closed, so
// the history takes the user back; a workspace switch keeps the pane known and is not a
// close, and the mobile view lands on its own history instead. Returns the function that
// stops it.
export function startRecording(): () => void {
  let seen: Signatures | null = null;
  let seenFocus: string | null = null;
  let seenFocusOpen = false;
  const recordPlace = (): void => {
    const state = clientState();
    // @call navigator.next-place Read where the user is now
    const { place, signatures } = nextPlace(state, seen, seenFocus);
    const closed =
      seenFocusOpen &&
      seenFocus !== null &&
      openPane(state, seenFocus) === undefined &&
      state.shellMode !== "mobile";
    seen = signatures;
    seenFocus = state.focusedPaneId;
    seenFocusOpen = seenFocus !== null && openPane(state, seenFocus) !== undefined;
    // Checked before the place is recorded: the pane shown in the closed one's place may report a
    // view in the same update, and that would otherwise become the place to go back to.
    // @call navigator.focused-pane-closed Go back to the previous open pane when the focused one closes
    if (closed && useNavigator.getState().focusedPaneClosed()) return;
    // @call navigator.observe Record the place
    useNavigator.getState().observe(place, Date.now());
  };
  const unsubscribe = subscribeClient(recordPlace);
  recordPlace();
  return unsubscribe;
}
