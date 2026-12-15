import type { CommandMeta, PaneDefinition } from "@pane-ade/core";

export const CONTRACT_VERSION = 3;

export interface PaneManifest {
  id: string;
  version: string;
  contract: number;
  panes?: Readonly<Record<string, PaneDefinition>>;
  commands?: readonly CommandMeta[];
}

export function isCompatible(manifest: PaneManifest, version = CONTRACT_VERSION): boolean {
  return manifest.contract === version;
}
