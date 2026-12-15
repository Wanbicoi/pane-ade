import { GIT } from "@pane-ade/contracts/git";
import { KERNEL } from "@pane-ade/sdk";
import type { ServerManifest } from "@pane-ade/sdk/server";
import { explorerConfigSchema } from "../shared/config.ts";
import { EXPLORER_WATCH } from "../shared/contract/index.ts";
import { explorerManifest } from "../shared/manifest.ts";
import { createExplorerRouter } from "./router.ts";
import { wireExplorerMessages } from "./wire.ts";

type ExplorerKernelDeps = Pick<Parameters<typeof createExplorerRouter>[0], "workspaces" | "config">;

export const explorerServerManifest: ServerManifest<ExplorerKernelDeps> = {
  ...explorerManifest,
  provides: [EXPLORER_WATCH],
  requires: [GIT, KERNEL],
  process: { child: "explorer" },
  config: explorerConfigSchema,
  router: (deps, services) =>
    createExplorerRouter({
      ...deps,
      explorerWatcher: services.require(EXPLORER_WATCH),
      git: services.require(GIT),
    }),
  publishers: (_deps, services) => [wireExplorerMessages(services.require(EXPLORER_WATCH))],
  // @unit explorer.close-pane Stop watching the folders of a closed pane
  onPaneClose: (_deps, services) => [
    // @call explorer.forget-pane Drop the pane's watches
    (paneId) => services.require(EXPLORER_WATCH).forgetPane(paneId),
  ],
};
