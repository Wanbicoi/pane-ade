import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode } from "react";
import { activateLink, isActivateGesture } from "../activate-link.ts";
import type { Link } from "../find-links.ts";

interface Props {
  link: Link;
  /** The pane the text sits in, handed to the command as the click's origin; none, no action. */
  paneId?: string;
  workspaceId?: string | null;
  children?: ReactNode;
}

// @unit ui.markdown-link Make a span of rendered text a link that the configured gesture opens
// Plain clicks keep selecting text unless `links.activation` says click. What the link is
// and what it does come from the configured pattern; the pane only supplies where the
// click happened. Outside a pane (no `paneId`) a link shows but does nothing.
export function MarkdownLink({ link, paneId, workspaceId, children }: Props): ReactElement {
  const open = (): void => {
    if (paneId === undefined) return;
    // @call ui.activate-link Run the link's command
    activateLink(link, { sourcePaneId: paneId, workspaceId });
  };
  const handleClick = (event: MouseEvent): void => {
    // @call ui.is-activate-gesture Require the configured gesture
    if (!isActivateGesture(event)) return;
    event.preventDefault();
    open();
  };
  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    open();
  };
  return (
    <button
      type="button"
      data-pane-ade-slot="markdown-link"
      title="Ctrl/Cmd-click to open"
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      {children}
    </button>
  );
}
