import { parsePaneConfig } from "@pane-ade/sdk";
import type { ClientContext, ClientManifest, PaneView } from "@pane-ade/sdk/client";
import {
  clientState,
  type Pane,
  reportError,
  shellWorkspaceId,
  trpcSend,
  workbench,
} from "@pane-ade/ui";
import { terminalPaneDefinition } from "../shared/index.ts";
import { terminalManifest } from "../shared/manifest.ts";
import { terminalExitPush, terminalStartedPush } from "../shared/messages.ts";
import { fetchTerminals } from "./api.ts";
import { ListPane } from "./ListPane.tsx";
import { listHeader } from "./list-header.ts";
import { newTerminalConfig } from "./newTerminalConfig.ts";
import { pruneTerminalStates, setTermState, syncTerminalStates } from "./state.ts";
import { TerminalPane } from "./TerminalPane.tsx";
import { useTerminalHeader } from "./terminal-header.ts";

function terminalTitle(pane: Pane): string {
  const { title, argv, cwd } = parsePaneConfig(terminalPaneDefinition, pane.config);
  if (title) return title;
  const firstArg = argv?.[0];
  if (firstArg) return firstArg;
  if (cwd) return cwd.split("/").filter(Boolean).pop() ?? cwd;
  return "terminal";
}

// @unit terminal.pane-terminal Terminal pane #pane
// What a user can do in a terminal pane, client and server together.
const terminalView: PaneView = {
  // @call terminal.start-client Open the pane: start the shell or reattach and replay scrollback
  // @call terminal.follow-gpu Choose GPU or DOM rendering and follow config edits live
  // @call terminal.wire-pushes Receive the shell's output pushed from the server
  // @call terminal.show-output See what the shell prints
  // @call terminal.send-input Type into the shell
  // @call terminal.refit-on-resize Resize the pane and the shell follows
  // @call terminal.pause-during-drag Drag a split handle without the terminal refitting every frame
  // @call terminal.keymap-passthrough Press an app shortcut without typing it into the shell
  // @call terminal.link-provider Click a URL, a file path or a configured pattern in the output
  // @call terminal.link-handler Click an OSC 8 hyperlink
  // @call terminal.follow-theme Edit the custom CSS and the terminal restyles live
  // @call terminal.track-states See whether the shell is starting, running or exited
  // @call terminal.header-title Name the terminal by the title its shell sets
  // @call terminal.restart-client Restart the shell after it exits
  // @call terminal.reset-on-restart See a fresh screen when the shell starts again
  // @call terminal.forget Close the pane to kill the shell and drop its history
  // @call terminal.pane-terminal-commands Commands
  icon: "monitor",
  title: terminalTitle,
  View: ({ pane }) => <TerminalPane pane={pane} />,
};

// @unit terminal.pane-list Terminal panes list #pane
const listView: PaneView = {
  // @call terminal.list-pane See every terminal pane with its live state
  // @call terminal.pane-list-header Show the list's title in its pane header
  // @call terminal.track-states Watch each terminal start, run and exit
  // @call terminal.pane-list-commands Commands
  icon: "list",
  title: () => "terminal panes",
  View: () => <ListPane />,
};

// @unit terminal.client Contribute the terminal pane UI
// Owns the xterm view, terminal view state, the terminal pane list,
// and the commands that create or restart a terminal.
function defineTerminalManifest(): ClientManifest {
  return {
    ...terminalManifest,
    views: { terminal: terminalView, panes: listView },
    paneHeader: { panes: listHeader, terminal: useTerminalHeader },
    commandHandlers: {
      // @unit terminal.cmd-new-terminal pane.newTerminal — open a terminal in the workspace directory, running args.argv when given
      "pane.newTerminal": (args) => {
        const state = clientState();
        const active = state.workspaces.find(
          (workspace) => workspace.id === shellWorkspaceId(state),
        );
        // @call ui.open Create the terminal pane
        void workbench.open({
          target: {
            kind: "pane",
            type: "terminal",
            config: newTerminalConfig(args, active?.path),
          },
          duplicate: true,
        });
      },
      // @unit terminal.cmd-new-list pane.newList — open a terminal panes list
      "pane.newList": () => {
        // @call ui.open Create the list pane
        void workbench.open({ target: { kind: "pane", type: "panes" }, duplicate: true });
      },
      // @unit terminal.cmd-focus-list pane.focusList — jump to the terminal panes list
      "pane.focusList": () => {
        // @call ui.open Reveal the list pane, creating it if absent (it is a singleton)
        void workbench.open({ target: { kind: "pane", type: "panes" } });
      },
      // @unit terminal.cmd-restart terminal.restart — restart the focused terminal
      "terminal.restart": () => {
        const state = clientState();
        const focused = state.panes.find((pane) => pane.id === state.focusedPaneId);
        if (focused?.type === "terminal") {
          // @call terminal.pane-runtime Restart the focused shell through the pane runtime
          trpcSend("terminal.restart", {
            paneId: focused.id,
            workspaceId: shellWorkspaceId(state) ?? undefined,
          });
        }
      },
    },
    // @unit terminal.track-states Keep each terminal's starting, running or exited state in step with the server
    activate(ctx: ClientContext) {
      const refresh = (): void => {
        // @call terminal.list-sessions Fetch the live sessions on connect
        void fetchTerminals()
          // @call terminal.sync-states Replace the stored states with the snapshot
          .then((terminals) => syncTerminalStates(terminals))
          .catch((error: unknown) =>
            reportError(error, {
              severity: "warning",
              key: "terminal.refresh",
              source: "terminal.refresh",
            }),
          );
      };
      ctx.onSnapshot(refresh);
      // TODO: pruning to the active workspace's panes drops state for terminals in other workspaces, so their list rows show "…" until that workspace is active.
      // @call terminal.prune-states Forget terminals whose panes were closed
      ctx.onPanesChanged((panes) => pruneTerminalStates(panes));
      ctx.onPush("terminal.started", terminalStartedPush, (message) => {
        // @call terminal.set-state Mark the terminal running
        setTermState(message.paneId, "running");
      });
      ctx.onPush("terminal.exit", terminalExitPush, (message) => {
        // @call terminal.set-state Mark the terminal exited
        setTermState(message.paneId, "exited");
      });
    },
  };
}

export const terminalClientManifest = defineTerminalManifest();
