import {
  addWorkspaceByPick,
  Button,
  Card,
  CardBody,
  Icon,
  List,
  ListItem,
  ListItemButton,
  reportError,
  trpcSend,
  useClientState,
  type Workspace,
} from "@pane-ade/ui";
import type { ReactElement } from "react";

// @unit client.workspace-where Say where a workspace is: its path, and its host when that is not this machine
// `troy:/home/troy/app` is a folder on the host `troy`; a plain path is a folder here.
function workspaceWhere(workspace: Workspace): string {
  return workspace.host === "local" ? workspace.path : `${workspace.host}:${workspace.path}`;
}

// @unit client.workspace-row One workspace in the list
function WorkspaceRow({ workspace, active }: { workspace: Workspace; active: boolean }) {
  // The mark is a read-out, not a control: it says a phone has something open in this workspace.
  const inMobile = useClientState((s) => (s.mobileViews[workspace.id]?.history.length ?? 0) > 0);
  return (
    <ListItem active={active}>
      <ListItemButton
        // @call server.app-activate-workspace Switch to the clicked workspace
        onClick={() => trpcSend("workspace.activate", { workspaceId: workspace.id })}
      >
        <span data-pane-ade-slot="dot" />
        <div data-pane-ade-slot="workspace-main">
          <div data-pane-ade-slot="workspace-head">
            <span data-pane-ade-slot="workspace-name">{workspace.name}</span>
            {active && <Icon name="check" />}
            {inMobile && (
              <span data-pane-ade-slot="workspace-mobile" title="Open in the mobile view">
                <Icon name="smartphone" />
              </span>
            )}
          </div>
          <p data-pane-ade-slot="workspace-path" title={workspaceWhere(workspace)}>
            {workspaceWhere(workspace)}
          </p>
        </div>
      </ListItemButton>
      <Button
        variant="ghost"
        size="icon"
        data-pane-ade-slot="button"
        aria-label={`Remove ${workspace.name}`}
        // @call server.app-remove-workspace Remove the workspace and tear down its panes
        onClick={() => trpcSend("workspace.remove", { workspaceId: workspace.id })}
      >
        <Icon name="trash-2" />
      </Button>
    </ListItem>
  );
}

// @unit client.workspaces-pane Manage workspaces (headless)
export function WorkspacesPane(): ReactElement {
  const workspaces = useClientState((s) => s.workspaces);
  const activeWorkspaceId = useClientState((s) => s.activeWorkspaceId);

  return (
    <Card>
      <CardBody>
        <List>
          {/* @call client.workspace-row Show one row per workspace */}
          {workspaces.map((workspace) => (
            <WorkspaceRow
              key={workspace.id}
              workspace={workspace}
              active={workspace.id === activeWorkspaceId}
            />
          ))}
        </List>
        <div data-pane-ade-slot="workspace-add">
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              // @call ui.add-workspace-by-pick Pick a folder in search and add it
              addWorkspaceByPick().catch((error: unknown) =>
                reportError(error, { source: "workspace.add" }),
              );
            }}
          >
            <Icon name="plus" /> add workspace
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
