interface ContextFacts {
  paneId: string;
  serverHost: string;
  serverPort: number;
  workspaceRoot?: string;
}

// @unit acp.context-block Write the PANE_ADE_* coordinates of a chat as text to paste into another agent
// The same names an agent started by this pane carries (`agentEnvironment`), plus a line that
// says what they are for, so an agent that never saw them can pick the work up with `ctl`.
export function formatContextBlock(facts: ContextFacts): string {
  const lines = [
    "I run inside pane-ade. These are the coordinates of the agent chat I am taking over:",
    "",
    "PANE_ADE=1",
    `PANE_ADE_PANE_ID=${facts.paneId}`,
    `PANE_ADE_HOST=${facts.serverHost}`,
    `PANE_ADE_PORT=${facts.serverPort}`,
  ];
  if (facts.workspaceRoot !== undefined) lines.push(`Workspace folder: ${facts.workspaceRoot}`);
  lines.push(
    "",
    "Export the PANE_ADE_* lines in your shell so `pane-ade ctl` reaches this server",
    "(`pane-ade ctl call pane.list` lists the panes; leave PANE_ADE_PANE_ID running).",
  );
  return lines.join("\n");
}
