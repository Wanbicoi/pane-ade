import type { AgentsView, DisplayState } from "./state.ts";

/** One dot on the bar: an agent pane, the state it shows and what its tooltip says. */
export interface AgentDot {
  paneId: string;
  state: DisplayState;
  /** The agent's own name or title, for a dot that has room to write it. */
  name: string;
  title: string;
}

// @unit agent.dots Derive one dot per agent pane, most urgent first
// A pane's lead row stands for it, in the list's order, so the bar and the agents
// pane agree on which agents there are. The dot shows the pane's state (a finished
// pane with a working subagent is partial), else the lead row's own.
export function agentDots(view: AgentsView): AgentDot[] {
  return view.rows
    .filter((row) => view.leadIds.has(row.id))
    .map((row) => {
      const state = view.paneStates.get(row.paneId) ?? row.state;
      const name = row.title !== null && row.title !== "" ? row.title : (row.app ?? "agent");
      return { paneId: row.paneId, state, name, title: `${name}: ${state}` };
    });
}
