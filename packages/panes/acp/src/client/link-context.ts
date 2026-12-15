import { createContext } from "react";

export interface AgentLinkOrigin {
  paneId: string;
  workspaceId: string;
  workspaceRoot?: string;
}

/** Undefined outside a pane (a preview), where a link shows but does nothing. */
export const AgentLinkContext = createContext<AgentLinkOrigin | undefined>(undefined);
