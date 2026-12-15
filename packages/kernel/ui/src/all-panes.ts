import { useEffect } from "react";
import { clientState } from "./active.ts";
import { reportError } from "./notifications.ts";
import { trpcQuery } from "./trpc.ts";
import type { Pane, Workspace } from "./types.ts";
import { useClientState } from "./use-client.ts";

// @unit ui.collect-all-panes Order the panes of every workspace surface and the dock
// The active workspace's panes come first, then the dock's (they follow the
// active workspace), then the other workspaces in their listed order.
/** @public */
export function collectAllPanes(
  workspaces: readonly Workspace[],
  activeWorkspaceId: string | null,
  panesByWorkspace: Readonly<Record<string, Pane[]>>,
  surfacePanes: readonly Pane[],
): Pane[] {
  const ordered = [...workspaces].sort(
    (a, b) => Number(b.id === activeWorkspaceId) - Number(a.id === activeWorkspaceId),
  );
  const lists = ordered.map((workspace) => panesByWorkspace[workspace.id] ?? []);
  const [active, ...others] = lists;
  const activeFirst = ordered[0]?.id === activeWorkspaceId;
  return activeFirst
    ? [...(active ?? []), ...surfacePanes, ...others.flat()]
    : [...surfacePanes, ...lists.flat()];
}

// @unit ui.use-all-panes Panes of every workspace, active workspace first
// The store keeps live panes for the active workspace and records
// pushes for the others; this hook fetches the workspaces it has not heard
// from yet, so lists can show and focus panes in any workspace.
export function useAllPanes(): Pane[] {
  const workspaces = useClientState((s) => s.workspaces);
  const activeWorkspaceId = useClientState((s) => s.activeWorkspaceId);
  const panesByWorkspace = useClientState((s) => s.panesByWorkspace);
  const surfacePanes = useClientState((s) => s.surfacePanes);

  // @call ui.trpc-query Fetch panes of workspaces not yet seen
  useEffect(() => {
    for (const workspace of workspaces) {
      if (workspace.id in clientState().panesByWorkspace) continue;
      trpcQuery("pane.list", { surfaceId: workspace.id })
        .then((panes) => clientState().seedWorkspacePanes(workspace.id, panes))
        .catch((error: unknown) =>
          reportError(error, {
            severity: "warning",
            key: `panes.list.${workspace.id}`,
            source: "panes.list",
          }),
        );
    }
  }, [workspaces]);

  return collectAllPanes(workspaces, activeWorkspaceId, panesByWorkspace, surfacePanes);
}
