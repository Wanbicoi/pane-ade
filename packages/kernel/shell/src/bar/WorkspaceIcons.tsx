import { Icon, trpcSend, useClientState } from "@pane-ade/ui";
import type { ReactElement } from "react";

// @unit client.bar-workspace-icons See each workspace as an icon on the bar, and click one to switch to it
// One button per workspace, titled with its name; the active one is marked. The icon is the
// one the user gave the workspace (`ui.set-workspace-icon`). Nothing is drawn with no workspace,
// so the bar keeps no gap.
export function WorkspaceIcons(): ReactElement | null {
  const workspaces = useClientState((s) => s.workspaces);
  const activeWorkspaceId = useClientState((s) => s.activeWorkspaceId);
  if (workspaces.length === 0) return null;
  return (
    <span data-pane-ade-slot="workspace-icons">
      {workspaces.map((workspace) => {
        const active = workspace.id === activeWorkspaceId;
        return (
          <button
            key={workspace.id}
            type="button"
            data-pane-ade-slot="workspace-icon"
            data-active={active || undefined}
            aria-current={active || undefined}
            title={workspace.name}
            aria-label={workspace.name}
            // @call server.app-activate-workspace Switch to the clicked workspace
            onClick={() => trpcSend("workspace.activate", { workspaceId: workspace.id })}
          >
            <Icon name={workspace.icon} />
          </button>
        );
      })}
    </span>
  );
}
