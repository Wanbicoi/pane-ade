import { workbench } from "@pane-ade/ui";
import type { AgentLinkOrigin } from "./link-context.ts";

// @unit acp.open-image Open an agent image in its viewer as a tab beside the chat
export function openAgentImage(path: string, origin: AgentLinkOrigin): void {
  // @call ui.open Open the file in its registered viewer
  void workbench.open({
    target: { kind: "file", path },
    from: { paneId: origin.paneId, workspaceId: origin.workspaceId },
    placement: "tab",
  });
}
