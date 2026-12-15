/** Where the reader left one conversation: the offset, and whether the view follows the end. */
interface ScrollSpot {
  top: number;
  following: boolean;
}

const spots = new Map<string, ScrollSpot>();

// @unit acp.remember-scroll Remember where the reader is in a pane's conversation
// Held in memory only: showing another tab unmounts the transcript, and this is what
// puts the reader back. A reload starts every conversation at its end again.
export function rememberScroll(paneId: string, spot: ScrollSpot): void {
  spots.set(paneId, spot);
}

// @unit acp.recall-scroll Read where the reader left a pane's conversation
export function recallScroll(paneId: string): ScrollSpot | undefined {
  return spots.get(paneId);
}

// @unit acp.forget-scroll Drop the remembered position of panes that are gone
export function forgetScroll(keep: ReadonlySet<string>): void {
  for (const paneId of spots.keys()) if (!keep.has(paneId)) spots.delete(paneId);
}
