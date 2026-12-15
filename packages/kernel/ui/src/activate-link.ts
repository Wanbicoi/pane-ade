import { type Link, linkActivation } from "./find-links.ts";
import { runCommand } from "./workbench.ts";

interface ActivateContext {
  sourcePaneId: string;
  sourcePath?: string | null;
  workspaceId?: string | null;
}

interface GestureEvent {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey?: boolean;
  button?: number;
}

// @unit ui.is-activate-gesture Check whether a click is the configured link gesture
// `links.activation` picks click, Ctrl/Cmd-click or Shift-click. The match is
// exact, so a click carrying another modifier keeps selecting and editing.
export function isActivateGesture(event: GestureEvent): boolean {
  if (event.button !== undefined && event.button !== 0) return false;
  const ctrl = event.metaKey || event.ctrlKey;
  const shift = event.shiftKey === true;
  switch (linkActivation()) {
    case "click":
      return !ctrl && !shift;
    case "ctrl-click":
      return ctrl && !shift;
    case "shift-click":
      return shift && !ctrl;
    default:
      return false;
  }
}

export function isLinkArmed(keys: Pick<GestureEvent, "metaKey" | "ctrlKey" | "shiftKey">): boolean {
  return isActivateGesture({ ...keys, button: 0 });
}

// @unit ui.activate-link Run a link's command with the matched text
// The kernel knows no link kind: opening a URL, a file or a search is the
// command's business. The pattern's `placement` goes along as an argument; its
// own arguments win over the context and the placement.
export function activateLink(link: Link, context: ActivateContext): void {
  const { sourcePaneId, sourcePath, workspaceId } = context;
  // @call ui.run-command Run the link's command
  runCommand(link.command, {
    sourcePaneId,
    placement: link.placement,
    ...(sourcePath !== undefined && sourcePath !== null ? { sourcePath } : {}),
    ...(workspaceId !== undefined && workspaceId !== null ? { workspaceId } : {}),
    ...link.args,
  });
}
