import { CONTRACT_VERSION, type PaneManifest } from "@pane-ade/sdk";

/** The kernel's search capability: it owns no pane, command or view. */
export const searchManifest = {
  id: "search",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
} as const satisfies PaneManifest;
