import { Button, Card, CardBody, List, ListItem, ListItemButton, workbench } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { AgentRecordView } from "../shared/index.ts";
import { refreshAgents } from "./refresh.ts";
import { StateIcon } from "./StateIcon.tsx";
import type { AgentsView, DisplayState } from "./state.ts";

/** The row's one line: the session title, else the app that reported. */
function name(agent: { title: string | null; app: string | null }): string {
  if (agent.title !== null && agent.title !== "") return agent.title;
  return agent.app ?? "unknown";
}

interface AgentsPaneViewProps {
  view: AgentsView;
  /** Show the rows in one section per workspace. */
  grouped: boolean;
  /** Only the agents of the shell's workspace and the dock are shown. */
  thisWorkspaceOnly: boolean;
  /** Whether any agent has reported, filtered or not: decides the empty hint. */
  hasAgents: boolean;
  error: string | null;
  focusedPaneId: string | null;
}

// @unit agent.pane-view Render the agents list: the error, the empty hint and the rows
export function AgentsPaneView({
  view,
  grouped,
  thisWorkspaceOnly,
  hasAgents,
  error,
  focusedPaneId,
}: AgentsPaneViewProps): ReactElement {
  const { rows, groups, leadIds } = view;

  const renderRow = (agent: AgentRecordView) => {
    const isLead = leadIds.has(agent.id);
    // A lead row shows its pane's state; a sub-row shows its own.
    const shown: DisplayState = isLead
      ? (view.paneStates.get(agent.paneId) ?? agent.state)
      : agent.state;
    return (
      <ListItem
        key={agent.id}
        data-state={shown}
        data-sub={isLead ? undefined : ""}
        active={agent.paneId === focusedPaneId && isLead}
      >
        <ListItemButton
          // @call ui.focus-pane Jump to the agent's pane when its row is clicked
          onClick={() => workbench.focusPane(agent.paneId)}
        >
          {/* @call agent.state-icon Show the agent's state */}
          <StateIcon state={shown} />
          <div data-pane-ade-slot="agent-main">
            <div data-pane-ade-slot="agent-head">
              <span data-pane-ade-slot="agent-title" title={name(agent)}>
                {name(agent)}
              </span>
            </div>
          </div>
        </ListItemButton>
      </ListItem>
    );
  };

  return (
    <Card>
      <CardBody>
        {error !== null && (
          <div data-pane-ade-slot="agents-error">
            <p data-pane-ade-slot="error-message" role="alert">
              {error}
            </p>
            {/* @call agent.refresh Retry after a failed load */}
            <Button size="xs" variant="outline" onClick={refreshAgents}>
              retry
            </Button>
          </div>
        )}
        {rows.length === 0 && error === null && (
          <p data-pane-ade-slot="empty-hint">
            {thisWorkspaceOnly && hasAgents
              ? "No agent in this workspace."
              : "No agent has reported yet. Agents that speak OSC 7501 show up here automatically."}
          </p>
        )}
        {grouped ? (
          groups.map((group) => (
            <section key={group.key} data-pane-ade-slot="agents-group">
              <h3 data-pane-ade-slot="agents-group-title">{group.title}</h3>
              <List>{group.agents.map(renderRow)}</List>
            </section>
          ))
        ) : (
          <List>{rows.map(renderRow)}</List>
        )}
      </CardBody>
    </Card>
  );
}
