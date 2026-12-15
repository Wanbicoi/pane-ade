import { KERNEL } from "@pane-ade/sdk";
import type { ServerManifest } from "@pane-ade/sdk/server";
import { SEARCH, searchConfigSchema } from "../shared/index.ts";
import { searchManifest } from "../shared/manifest.ts";
import { createSearchRouter } from "./router.ts";

type SearchKernelDeps = Pick<Parameters<typeof createSearchRouter>[0], "workspaces" | "config">;

/**
 * NOTE: The kernel's search service. It runs as a supervised child process, so a
 * runaway index or ripgrep cannot take the server down, and the composition
 * root always loads it.
 */
export const searchServerManifest: ServerManifest<SearchKernelDeps> = {
  ...searchManifest,
  provides: [SEARCH],
  // The child reads each workspace through the kernel's `hostCall` (`child.ts`).
  requires: [KERNEL],
  process: { child: "search" },
  config: searchConfigSchema,
  router: (deps, services) => createSearchRouter({ ...deps, files: services.require(SEARCH) }),
};
