import { type Pane, useAllPanes, useClientState } from "@pane-ade/ui";
import { phoneWorkspaceId } from "@pane-ade/ui/host";

/** The panes of one place a pane can live: a workspace, or the dock and the floats. */
export interface PaneGroup {
  key: string;
  title: string;
  panes: Pane[];
}

interface PaneGroups {
  groups: PaneGroup[];
  /** NOTE: False while a workspace's panes have not arrived yet, so a missing id may still exist. */
  complete: boolean;
}

// @unit client.use-pane-groups Every pane the client knows, grouped by where it lives
// The phone's workspace comes first, then each other workspace's, then the
// dock's and the floats'. Workspaces not heard from yet are fetched, so the groups fill in.
export function usePaneGroups(): PaneGroups {
  // @call ui.use-all-panes Fetch the panes of the workspaces not heard from yet
  useAllPanes();
  const workspaces = useClientState((s) => s.workspaces);
  const activeWorkspaceId = useClientState((s) => s.activeWorkspaceId);
  const panes = useClientState((s) => s.panes);
  const panesByWorkspace = useClientState((s) => s.panesByWorkspace);
  const surfacePanes = useClientState((s) => s.surfacePanes);
  const phoneWorkspace = useClientState(phoneWorkspaceId);

  const ordered = [
    ...workspaces.filter((workspace) => workspace.id === phoneWorkspace),
    ...workspaces.filter((workspace) => workspace.id !== phoneWorkspace),
  ];
  const groups: PaneGroup[] = [
    ...ordered.map((workspace) => ({
      key: workspace.id,
      title: workspace.name,
      panes: workspace.id === activeWorkspaceId ? panes : (panesByWorkspace[workspace.id] ?? []),
    })),
    { key: "dock", title: "Dock", panes: surfacePanes },
  ];
  const complete = workspaces.every(
    (workspace) => workspace.id === activeWorkspaceId || workspace.id in panesByWorkspace,
  );
  return { groups: groups.filter((group) => group.panes.length > 0), complete };
}
