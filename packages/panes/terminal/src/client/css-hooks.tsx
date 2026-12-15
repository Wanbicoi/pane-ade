import type { CssHooksScenario } from "@pane-ade/sdk/client";
import { type Pane, seedClientState, seedStore } from "@pane-ade/ui";
import { ListPane } from "./ListPane.tsx";
import { useTerminalState } from "./state.ts";
import { TerminalPane } from "./TerminalPane.tsx";

const NOW = 1_700_000_000_000;

function terminal(id: string, title: string, cwd: string): Pane {
  return {
    id,
    surfaceId: "w1",
    type: "terminal",
    config: { cwd, title },
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const PANE = terminal("t1", "dev server", "/home/user/pane-ade");

const PANES = [
  PANE,
  terminal("t2", "shell", "/home/user"),
  terminal("t3", "build", "/home/user/pane-ade/packages"),
];

type States = Record<string, "starting" | "running" | "exited">;

const seed =
  (states: States, panes: Pane[] = PANES) =>
  () => {
    seedClientState({
      panes,
      workspaces: [
        {
          id: "w1",
          name: "pane-ade",
          host: "local",
          icon: "folder-open",
          path: "/home/user/pane-ade",
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      activeWorkspaceId: "w1",
      panesByWorkspace: { w1: panes },
      focusedPaneId: panes[0]?.id ?? null,
    });
    seedStore(useTerminalState, { states });
  };

export const terminalCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "terminal",
    title: "Live terminal",
    about:
      "`terminal-host` is the element xterm mounts into. While a split or edge-bar handle is dragged, " +
      "the kernel hides the whole pane body (`pane-body` carries `data-resizing`).",
    seed: seed({ t1: "running" }),
    render: () => <TerminalPane pane={PANE} />,
  },
  {
    kind: "pane",
    name: "terminal",
    title: "Process exited",
    about: "An overlay with a restart button covers the host once the process has exited.",
    seed: seed({ t1: "exited" }),
    render: () => <TerminalPane pane={PANE} />,
  },
  {
    kind: "pane",
    name: "panes",
    title: "No terminal panes",
    seed: seed({}, []),
    render: () => <ListPane />,
  },
  {
    kind: "pane",
    name: "panes",
    title: "Terminal panes",
    about:
      "One row per terminal pane. `terminal-status` `data-state` is starting, running, exited or " +
      "unknown (no state yet). `terminal-status-dot` `data-state` is the state another pane reports for " +
      "the pane (an agent's, for instance), else live or idle. `aria-current` marks the focused pane.",
    seed: seed({ t1: "running", t2: "exited", t3: "starting" }),
    render: () => <ListPane />,
  },
];
