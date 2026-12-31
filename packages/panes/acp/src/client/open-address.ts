import { activateLink, findLinks } from "@pane-ade/ui";
import type { AgentLinkOrigin } from "./link-context.ts";

// @unit acp.open-address Open an address the agent gave through the link pattern that matches all of it
// A markdown link and a card's open button both come here. With no pattern for the address,
// nothing opens.
export function openAgentAddress(href: string, origin: AgentLinkOrigin): void {
  // @call ui.find-links-configured Find the pattern for the address
  const link = findLinks(href, "acp").find((found) => found.from === 0 && found.to === href.length);
  // @call ui.activate-link Run its command
  if (link) activateLink(link, { sourcePaneId: origin.paneId, workspaceId: origin.workspaceId });
}
