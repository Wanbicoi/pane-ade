import { CONTRACT_VERSION, type PaneManifest } from "@pane-ade/sdk";
import { KERNEL_COMMANDS } from "./commands.ts";
import { KERNEL_PANES } from "./panes.ts";

/*
 * NOTE: Kernel-owned contributions to the side-neutral catalog. Panes contribute
 * through their shared manifests; this manifest keeps the kernel entries in
 * the same shape so the catalog has one composition path.
 */
export const KERNEL_MANIFEST = {
  id: "kernel",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: KERNEL_PANES,
  commands: KERNEL_COMMANDS,
} as const satisfies PaneManifest;
