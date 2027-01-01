import type {
  ClientManifest,
  PaneStatusHook,
  PaneView,
  SearchContext,
  SearchProvider,
} from "@pane-ade/sdk/client";
import { fuzzyScore } from "@pane-ade/sdk/client";
import { paneTitle, workbench } from "@pane-ade/ui";
import { agentsChanged, agentsManifest } from "../shared/index.ts";
import { AgentDots } from "./AgentDots.tsx";
import { AgentsPane } from "./AgentsPane.tsx";
import { useAgentsHeader } from "./agents-header.ts";
import { PaneAgentBadge } from "./PaneAgentBadge.tsx";
import { applyAgentsPush, refreshAgents } from "./refresh.ts";
import { paneStatus, STATE_ORDER, useAgents, useAgentsChoices } from "./state.ts";

// @unit agent.pane-agents Agents pane #pane
// What a user sees and does in the agents pane: the list, its live updates,
// and where the reports come from.
const agentsView: PaneView = {
  // @call agent.server Start the agents process: load saved records and follow the terminal
  // @call agent.refresh Load the list when the client connects, and retry after a failure
  // @call agent.pane See every agent sorted by state, with its message and progress
  // @call agent.pushed Watch the list update live as agents report
  // @call agent.publish-changes Push the full list whenever it changes
  // @call agent.pane-status See an agent's state in its pane header and in pane lists
  // @call agent.search-agents Search for an agent and jump to its pane
  // @call agent.forget-pane-agents Close a pane and its agents are forgotten
  // @call agent.pane-agents-header Show the title and the workspace and group switches in the header
  // @call agent.bar-dots See each agent pane as a dot with its short title on the bar, and click one to focus it
  // @call agent.pane-agents-commands Commands
  icon: "users",
  title: () => "agents",
  View: ({ pane }) => <AgentsPane paneId={pane.id} />,
};

// @unit agent.pane-status Report a pane's root agent state to the pane header and pane lists
// The shell's pane header and terminal's pane list read this through
// the pane-status hook, so neither names agents.
const agentPaneStatus: PaneStatusHook = (pane) => {
  const agents = useAgents((s) => s.agents);
  const agent = agents.find((a) => a.paneId === pane.id && a.recordId === null);
  // @call agent.pane-state Derive the pane's state from its own and sub-records
  const state = paneStatus(agents, pane.id);
  if (!agent || state === undefined) return undefined;
  // @call agent.pane-agent-badge Show the badge in the pane header
  return {
    state,
    badge: <PaneAgentBadge state={state} app={agent.app} />,
    priority: STATE_ORDER[state],
    // NOTE: An empty text is the same as none, so a line with nothing to say is left out.
    ...(agent.title !== null && agent.title !== "" ? { title: agent.title } : {}),
    ...(agent.app !== null && agent.app !== "" ? { label: agent.app } : {}),
  };
};

// @unit agent.search-agents Search agents
function searchAgents({ query, panes }: SearchContext) {
  const out: ReturnType<NonNullable<SearchProvider["search"]>> = [];
  for (const agent of useAgents.getState().agents) {
    const haystack = `${agent.app ?? ""} ${agent.title ?? ""} ${agent.msg ?? ""} ${agent.state}`;
    const score = query ? fuzzyScore(query, haystack) : 0;
    if (query && score < 0) continue;
    const owner = panes.find((pane) => pane.id === agent.paneId);
    if (!owner) continue;
    // @call ui.focus-pane Focus agent pane
    out.push({
      key: `agent:${agent.id}`,
      title: agent.title ?? agent.app ?? "(agent)",
      subtitle: agent.msg ?? paneTitle(owner),
      badge: `${agent.state}${agent.recordId ? " ↳" : ""}`,
      score: query ? score - 20 : 20,
      run: () => workbench.focusPane(owner.id),
    });
  }
  return out;
}

// @unit agent.client Contribute the agents pane UI
// Owns the agent list state: it listens for the pane's own
// `agents.changed` push and refetches after every (re)connect, since a push
// missed while disconnected is not replayed.
export const agentsClientManifest: ClientManifest = {
  ...agentsManifest,
  views: { agents: agentsView },
  commandHandlers: {
    // @unit agent.cmd-new-agents pane.newAgents — open the agents pane
    "pane.newAgents": () => {
      // @call ui.open Create another agents pane
      void workbench.open({ target: { kind: "pane", type: "agents" }, duplicate: true });
    },
    // @unit agent.cmd-focus-agents pane.focusAgents — jump to the agents pane
    "pane.focusAgents": () => {
      // @call ui.open Reveal the agents pane, creating it if absent (it is a singleton)
      void workbench.open({ target: { kind: "pane", type: "agents" } });
    },
  },
  paneStatus: { agent: agentPaneStatus },
  paneHeader: { agents: useAgentsHeader },
  barWidgets: { dots: { side: "center", mobile: { side: "center" }, Widget: AgentDots } },
  searchProviders: [{ kind: "agent", search: searchAgents }],
  activate(ctx) {
    ctx.onPush("agents.changed", agentsChanged, ({ agents }) => {
      applyAgentsPush(agents);
    });
    ctx.onSnapshot(refreshAgents);
    ctx.onPaneRemoved((paneId) => useAgentsChoices.getState().drop(paneId));
    refreshAgents();
  },
};
