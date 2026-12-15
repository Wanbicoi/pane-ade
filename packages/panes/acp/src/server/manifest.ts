import { AGENTS } from "@pane-ade/contracts/agents";
import { KERNEL } from "@pane-ade/sdk";
import type { ServerManifest } from "@pane-ade/sdk/server";
import { ACP } from "../shared/contract/index.ts";
import { acpManifest } from "../shared/manifest.ts";
import type { AcpMethodDeps } from "./methods.ts";
import { createAcpRouter } from "./router.ts";
import { wireAcpMessages } from "./wire.ts";

type AcpKernelDeps = Pick<AcpMethodDeps, "workspaces" | "layout" | "app">;

// @unit acp.server-manifest Contribute the ACP server surface
export const acpServerManifest: ServerManifest<AcpKernelDeps> = {
  ...acpManifest,
  provides: [ACP],
  // The agent's process holds no host: it asks the kernel for the one the workspace runs on.
  requires: [AGENTS, KERNEL],
  process: { child: "acp", runsProgram: true },
  router: (deps, services) => createAcpRouter({ ...deps, acp: services.require(ACP) }),
  // @call acp.wire-pushes Forward session changes
  publishers: (_deps, services) => [wireAcpMessages(services.require(ACP))],
  // A closed pane ends its agent and forgets its session.
  // @unit acp.forget-pane-session Stop a closed pane's agent
  onPaneClose: (_deps, services) => [
    // @call acp.service-close Stop the agent and forget its session
    (paneId) => services.require(ACP).close(paneId),
  ],
};
