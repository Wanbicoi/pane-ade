import type { CssHooksScenario } from "@pane-ade/sdk/client";
import { type Pane, seedStore, type Workspace } from "@pane-ade/ui";
import type { AgentRecordView } from "../shared/index.ts";
import { AgentDotsView } from "./AgentDotsView.tsx";
import { AgentsPane } from "./AgentsPane.tsx";
import { AgentsPaneView } from "./AgentsPaneView.tsx";
import { agentDots } from "./agent-dots.ts";
import { PaneAgentBadge } from "./PaneAgentBadge.tsx";
import { agentsView, useAgents } from "./state.ts";

const NOW = 1_700_000_000_000;

function pane(id: string, surfaceId: string): Pane {
  return {
    id,
    surfaceId,
    type: "terminal",
    config: {},
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function agent(id: string, patch: Partial<AgentRecordView>): AgentRecordView {
  return {
    id,
    paneId: "p1",
    recordId: null,
    app: "claude",
    title: null,
    msg: null,
    kind: null,
    progress: null,
    state: "working",
    firstSeenAt: NOW,
    lastSeenAt: NOW,
    ...patch,
  };
}

const AGENTS = [
  agent("a1", {
    app: "opencode",
    title: "WPS Office Times New Roman rendering",
    state: "blocked",
    kind: "permission",
    msg: "Run bun test?",
  }),
  agent("a2", { app: "codex", state: "working", progress: 40 }),
  agent("a3", { state: "working", recordId: "task-1", msg: "Reading the repo" }),
  agent("a4", { state: "error", msg: "Tool call failed" }),
  agent("a5", { state: "done" }),
  // A finished pane whose subagent still works shows partial.
  agent("a6", { paneId: "p5", app: "claude", title: "Refactor the parser", state: "done" }),
  agent("a7", {
    paneId: "p5",
    app: "claude",
    recordId: "task-2",
    state: "working",
    msg: "Searching the tests",
  }),
];

const seed =
  (agents: AgentRecordView[], error: string | null = null) =>
  () => {
    seedStore(useAgents, { agents, error });
  };

const workspace = (id: string, name: string): Workspace => ({
  id,
  name,
  host: "local",
  icon: "folder-open",
  path: `/work/${name}`,
  createdAt: NOW,
  updatedAt: NOW,
});

// Two workspaces and the dock: the blocked agent sits in the shell's workspace, the other two elsewhere.
const GROUPED = agentsView({
  agents: [
    agent("a1", { paneId: "p1", state: "blocked", msg: "Run bun test?", app: "opencode" }),
    agent("a2", { paneId: "p2", state: "working", progress: 40, app: "codex" }),
    agent("a3", { paneId: "p3", state: "done", app: "claude" }),
  ],
  panes: [pane("p1", "w1"), pane("p2", "w2")],
  dockPaneIds: new Set(["p3"]),
  workspaces: [workspace("w1", "api"), workspace("w2", "web")],
  firstWorkspaceId: "w1",
  thisWorkspaceOnly: false,
});

export const agentsCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "agents",
    title: "No agents",
    about: "Nothing has reported yet.",
    seed: seed([]),
    render: () => <AgentsPane paneId="css-agents" />,
  },
  {
    kind: "pane",
    name: "agents",
    title: "Agents reporting",
    about:
      "One row per agent, blocked first. `data-state` is idle, working, partial, blocked, done or error; a lead row shows its pane's state, so a finished pane with a working subagent is partial. " +
      "A row is one line: the session `agent-title`, or the app name when the agent reports no title. " +
      'Each pane has one lead row (its own record, else its first). Every other row of that pane has `data-sub` and is hidden by default; a theme shows it with `[data-pane-ade-slot="list-item"][data-sub] { display: list-item }`.',
    seed: seed(AGENTS),
    render: () => <AgentsPane paneId="css-agents" />,
  },
  {
    kind: "pane",
    name: "agents",
    title: "Agents grouped by workspace",
    about:
      "The header's group switch is checked. Each workspace is an `agents-group` section headed by an `agents-group-title`, the shell's workspace first and the dock last; a section holds the rows of its panes, most urgent first.",
    render: () => (
      <AgentsPaneView
        view={GROUPED}
        grouped
        thisWorkspaceOnly={false}
        hasAgents
        error={null}
        focusedPaneId={null}
      />
    ),
  },
  {
    kind: "pane",
    name: "agents",
    title: "List fetch failed",
    about:
      "The list request failed; the error message and a retry button replace the empty hint. A later push or a successful retry clears it.",
    seed: seed([], "agents.list: connection refused"),
    render: () => <AgentsPane paneId="css-agents" />,
  },
  {
    kind: "entry",
    name: "agents",
    title: "Agent badge in a pane header",
    about:
      "Shown in the header of a pane that hosts an agent, next to the pane title: the state icon only, with the agent's app as its tooltip.",
    render: () => <PaneAgentBadge state="working" app="claude" />,
  },
  {
    kind: "entry",
    name: "agents",
    title: "Agent dots on the bar",
    about:
      "The `agents.dots` bar widget: an `agent-dots` row holding one `agent-dot` button per agent pane, most urgent first, each holding the pane's state icon and an `agent-dot-title` with the agent's name, which the theme cuts to 12 characters with an ellipsis. `data-state` is the pane's state (idle, working, partial, blocked, done or error) on the button and its icon; the button of the focused pane has `aria-current`. Its tooltip names the agent and the state. The desktop bar and the mobile bar draw the same widget.",
    render: () => (
      <AgentDotsView dots={agentDots(GROUPED)} focusedPaneId="p2" onFocus={() => undefined} />
    ),
  },
];
