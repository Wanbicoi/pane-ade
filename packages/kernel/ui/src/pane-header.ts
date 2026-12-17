import type { PaneHeader, PaneHeaderAction } from "@pane-ade/sdk/client";
import { useEffect, useRef } from "react";
import type { Pane } from "./types.ts";
import { useClient } from "./use-client.ts";

/** Named functions a pane's body hands its header, so a header button can act on the body. */
export type PaneHandlers = Readonly<Record<string, () => void>>;

const handlersByPane = new Map<string, () => PaneHandlers>();

// @unit ui.use-pane-handlers Hand a pane body's current handlers to its header
// The header reads them when a button is pressed, not when it renders, so a body that
// re-renders with new closures does not re-render the header.
export function usePaneHandlers(paneId: string, handlers: PaneHandlers): void {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const read = (): PaneHandlers => latest.current;
    handlersByPane.set(paneId, read);
    return () => {
      if (handlersByPane.get(paneId) === read) handlersByPane.delete(paneId);
    };
  }, [paneId]);
}

// @unit ui.run-pane-handler Call a handler the pane body handed its header
export function runPaneHandler(paneId: string, name: string): void {
  handlersByPane.get(paneId)?.()[name]?.();
}

/** A pane's header as shown: its title, its tooltip and every contributed action. */
interface ShownPaneHeader {
  title: string;
  hint: string | undefined;
  actions: readonly PaneHeaderAction[];
}

// @unit ui.use-pane-header Read the header that panes contribute for one pane
// Calls every contributed header hook on each render. The title is the pane's own name, else
// the first title a hook sets, else the pane type's derived title; the hint is the first one a
// hook sets, shown as the title's tooltip; the actions
// are every hook's actions, in hook order. The pane header reads it through this, so it
// never names the pane that contributes the actions.
export function usePaneHeader(pane: Pane): ShownPaneHeader {
  const runtime = useClient();
  let live: string | undefined;
  let hint: string | undefined;
  const actions: PaneHeaderAction[] = [];
  for (const hook of runtime.paneHeaderHooks) {
    const header: PaneHeader | undefined = hook(pane);
    if (header === undefined) continue;
    if (live === undefined) live = header.title;
    if (hint === undefined) hint = header.hint;
    actions.push(...(header.actions ?? []));
  }
  return { title: pane.title ?? live ?? runtime.paneTitle(pane), hint, actions };
}

// @unit ui.use-pane-title Name a pane wherever it is shown, following its live state
// The same title as its header, so a tab, a list row and the header agree, and each
// re-renders when the state behind a header hook's title changes.
export function usePaneTitle(pane: Pane): string {
  return usePaneHeader(pane).title;
}
