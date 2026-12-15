import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import { workbench } from "@pane-ade/ui";
import { navigatorManifest } from "../shared/index.ts";
import { NavigatorPane } from "./NavigatorPane.tsx";
import { useNavigatorHeader } from "./navigator-header.ts";
import { startRecording } from "./recorder.ts";
import { reportNavigatorError, useNavigator } from "./state.ts";

// @unit navigator.pane-navigator Navigator pane #pane
const navigatorView: PaneView = {
  icon: "git-branch",
  title: () => "navigator",
  // @call navigator.pane Show the history as a branching graph
  // @call navigator.start-recording Add each place the user reaches to the history
  // @call navigator.hydrate Read the stored history when the client starts
  // @call navigator.go-to Go to a stop and show its place
  // @call navigator.pane-navigator-commands Commands
  View: ({ pane }) => <NavigatorPane pane={pane} />,
};

// @unit navigator.client Contribute the navigator pane and its commands
// The history is recorded from the client's start, not from the pane being open, so Back and
// Forward in the bar work with no navigator on screen.
function defineNavigatorClientManifest(): ClientManifest {
  // @unit navigator.pane-navigator-commands Commands
  const commandHandlers = {
    // @call navigator.new-pane pane.newNavigator — New navigator pane
    // @unit navigator.new-pane Open the navigator pane
    "pane.newNavigator": () => {
      // @call ui.open Reveal the navigator pane, or create it (it is a singleton)
      void workbench.open({ target: { kind: "pane", type: "navigator" } });
    },
    // @call navigator.back navigator.back — Go back
    "navigator.back": () => {
      void useNavigator.getState().back().catch(reportNavigatorError);
    },
    // @call navigator.forward navigator.forward — Go forward
    "navigator.forward": () => {
      void useNavigator.getState().forward().catch(reportNavigatorError);
    },
  };
  return {
    ...navigatorManifest,
    views: { navigator: navigatorView },
    paneHeader: { navigator: useNavigatorHeader },
    // @call navigator.close-successor Show the stop behind when the focused pane closes
    closeSuccessor: (closing) => useNavigator.getState().closeSuccessor(closing),
    commandHandlers,
    activate(ctx) {
      let stopRecording: (() => void) | null = null;
      let disposed = false;
      // NOTE: The stored history is read first, so the first place recorded joins it.
      void useNavigator
        .getState()
        .hydrate()
        .then(() => {
          // @call navigator.start-recording Add each place the user reaches to the history
          if (!disposed) stopRecording = startRecording();
        })
        .catch(reportNavigatorError);
      ctx.onDispose(() => {
        disposed = true;
        stopRecording?.();
      });
    },
  };
}

export const navigatorClientManifest = defineNavigatorClientManifest();
