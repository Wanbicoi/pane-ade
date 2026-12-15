// @unit acp.follow-growth Watch a conversation's blocks and call back when one grows
// An image that loads after its entry grows its block without a new entry, so an effect keyed
// on the entries does not run. Watching each block catches that growth. Returns the stop function.
export function followBlockGrowth(box: HTMLElement, onGrow: () => void): () => void {
  if (typeof ResizeObserver === "undefined") return () => undefined;
  const observer = new ResizeObserver(onGrow);
  for (const child of Array.from(box.children)) observer.observe(child);
  return () => observer.disconnect();
}
