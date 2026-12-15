import { CONTRACT_VERSION, type PaneManifest } from "@pane-ade/sdk";
import { diffPaneDefinition } from "./diff.ts";
import { reviewPaneDefinition } from "./review.ts";

export const gitManifest = {
  id: "git",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { diff: diffPaneDefinition, review: reviewPaneDefinition },
  commands: [],
} as const satisfies PaneManifest;
