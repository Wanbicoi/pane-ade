import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";
import { terminalCommands } from "./commands.ts";
import { terminalPaneDefinition } from "./pane.ts";

const terminalPane = {
  ...terminalPaneDefinition,
} as const;

const terminalListPane = emptyPaneDefinition("panes", {
  singleton: true,
  traits: { narrow: true },
});

export const terminalManifest = {
  id: "terminal",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    terminal: terminalPane,
    panes: terminalListPane,
  },
  commands: terminalCommands,
} as const satisfies PaneManifest;
