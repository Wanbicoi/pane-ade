import { rememberScroll } from "./scroll-memory.ts";

/** The shown conversation's own way to go to its end, by pane. */
const bottoms = new Map<string, () => void>();

// @unit acp.follow-send Bring a conversation to its end when a message is sent into it
// A shown conversation scrolls itself down. One that is not shown is remembered as following
// the end, so it opens at its end.
export function followSend(paneId: string): void {
  const toBottom = bottoms.get(paneId);
  if (toBottom) toBottom();
  else rememberScroll(paneId, { top: 0, following: true });
}

// @unit acp.watch-sends Register how a shown conversation goes to its end when a message is sent
// The returned function unregisters it when the conversation is no longer shown.
export function watchSends(paneId: string, toBottom: () => void): () => void {
  bottoms.set(paneId, toBottom);
  return () => {
    if (bottoms.get(paneId) === toBottom) bottoms.delete(paneId);
  };
}
