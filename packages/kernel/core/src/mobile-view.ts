import { z } from "zod";

/** Stops kept per instance; older ones fall off the front. */
const MAX_HISTORY = 50;

// Zod strips keys the schema does not declare, so a stored view's extra
// fields are dropped on its next write.
export const mobileViewSchema = z.object({
  history: z.array(z.string()),
  index: z.number().int(),
});

/** Where a workspace's mobile view is, the same for every phone: the panes it visited, oldest first, and which of them is shown. */
export type MobileView = z.infer<typeof mobileViewSchema>;

/** A workspace with no history yet. */
export const EMPTY_MOBILE_VIEW: MobileView = { history: [], index: -1 };

export function shownPaneId(instance: MobileView): string | null {
  return instance.history[instance.index] ?? null;
}

// @unit core.mobile-show-in Show a pane in a mobile view, forking the history after the shown one
// Like a browser: going back and then somewhere new drops the forward stops.
// Showing the pane already shown changes nothing.
/** @public The server applies it through `applyMobileAction`; the tests cover it directly. */
export function showIn(instance: MobileView, paneId: string): MobileView {
  if (shownPaneId(instance) === paneId) return instance;
  const history = [...instance.history.slice(0, instance.index + 1), paneId].slice(-MAX_HISTORY);
  return { history, index: history.length - 1 };
}

// @unit core.mobile-back-in Go back one stop
/** @public The mobile shell's bar walks the history with these; the tests cover them. */
export function backIn(instance: MobileView): MobileView {
  return instance.index > 0 ? { ...instance, index: instance.index - 1 } : instance;
}

// @unit core.mobile-forward-in Go forward one stop
/** @public See `backIn`. */
export function forwardIn(instance: MobileView): MobileView {
  return instance.index < instance.history.length - 1
    ? { ...instance, index: instance.index + 1 }
    : instance;
}

// @unit core.mobile-prune-in Drop the panes that no longer exist from a history
// The shown pane stays shown when it survived; otherwise the view lands on
// the nearest earlier survivor, else the first one left.
/** @public See `backIn`. */
export function pruneIn(instance: MobileView, exists: (paneId: string) => boolean): MobileView {
  const history = instance.history.filter(exists);
  if (history.length === instance.history.length) return instance;
  const before = instance.history.slice(0, instance.index + 1).filter(exists).length;
  const index = before > 0 ? before - 1 : history.length > 0 ? 0 : -1;
  return { history, index };
}

/** What a phone asks of a workspace's mobile view. */
export const mobileActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("show"), paneId: z.string() }),
  z.object({ kind: z.literal("back") }),
  z.object({ kind: z.literal("forward") }),
]);

export type MobileAction = z.infer<typeof mobileActionSchema>;

// @unit core.mobile-apply Apply one phone request to a workspace's mobile view
// The server runs this under the workspace's lock, so two phones cannot
// overwrite each other: each request lands on the state the other left.
export function applyMobileAction(view: MobileView, action: MobileAction): MobileView {
  switch (action.kind) {
    case "show":
      return showIn(view, action.paneId);
    case "back":
      return backIn(view);
    case "forward":
      return forwardIn(view);
  }
}
