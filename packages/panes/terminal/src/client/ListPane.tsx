import { parsePaneConfig } from "@pane-ade/sdk";
import {
  Button,
  Card,
  CardBody,
  closePanes,
  Icon,
  List,
  ListItem,
  ListItemButton,
  type Pane,
  useAllPanes,
  useClientState,
  usePaneStatus,
  usePaneTitle,
  workbench,
} from "@pane-ade/ui";
import type { ReactElement } from "react";
import { terminalPaneDefinition } from "../shared/index.ts";
import { useTerminalState } from "./state.ts";

// @unit terminal.list-row Render one terminal pane row
// The dot shows the state another pane reports for the pane (an
// agent, say) when there is one, else whether the terminal is live. The row
// reads that through the pane-status hook, so terminal never names the
// pane reporting it.
function TerminalRow({
  pane,
  termState,
  active,
}: {
  pane: Pane;
  termState: string | undefined;
  active: boolean;
}) {
  const reported = usePaneStatus(pane)?.state;
  // @call ui.use-pane-title Name the row by the pane's live title
  const title = usePaneTitle(pane);

  return (
    <ListItem data-pane-id={pane.id} active={active}>
      {/* @call ui.use-pane-status Show the state another pane reports on the dot */}
      <ListItemButton
        onClick={() => {
          // @call ui.focus-pane Jump to the terminal when its row is clicked
          workbench.focusPane(pane.id);
        }}
      >
        <span
          data-pane-ade-slot="terminal-status-dot"
          data-state={reported ?? (termState === "running" ? "live" : "idle")}
        />
        <div data-pane-ade-slot="terminal-main">
          <div data-pane-ade-slot="terminal-title">{title}</div>
          <p data-pane-ade-slot="terminal-cwd">
            {parsePaneConfig(terminalPaneDefinition, pane.config).cwd ?? ""}
          </p>
        </div>
        <span data-pane-ade-slot="terminal-status" data-state={termState ?? "unknown"}>
          {termState === "running" ? "live" : (termState ?? "…")}
        </span>
      </ListItemButton>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Close ${title}`}
        onClick={() => {
          // @call ui.close-panes Close the terminal pane from its row
          closePanes([pane.id]);
        }}
      >
        <Icon name="trash-2" />
      </Button>
    </ListItem>
  );
}

// @unit terminal.list-pane List terminal panes with live state (headless)
export function ListPane(): ReactElement {
  const panes = useAllPanes();
  const termStates = useTerminalState((s) => s.states);
  const focusedPaneId = useClientState((s) => s.focusedPaneId);

  // TODO: rows from other workspaces are not labelled or grouped by workspace name.
  const terminals = panes.filter((pane) => pane.type === "terminal");

  return (
    <Card>
      <CardBody>
        <span data-pane-ade-slot="count">{terminals.length}</span>
        {terminals.length === 0 && (
          <p data-pane-ade-slot="empty-hint">No terminal panes. Add one from the toolbar.</p>
        )}
        <List>
          {/* @call terminal.list-row Show one row per terminal with its state */}
          {terminals.map((pane) => (
            <TerminalRow
              key={pane.id}
              pane={pane}
              termState={termStates[pane.id]}
              active={pane.id === focusedPaneId}
            />
          ))}
        </List>
      </CardBody>
    </Card>
  );
}
