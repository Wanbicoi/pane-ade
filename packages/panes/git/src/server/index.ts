import { KERNEL } from "@pane-ade/sdk";
import type { ServerManifest } from "@pane-ade/sdk/server";
import { GIT } from "../shared/contract/index.ts";
import { gitManifest } from "../shared/manifest.ts";
import { createGitRouter } from "./router.ts";

type GitKernelDeps = Pick<Parameters<typeof createGitRouter>[0], "workspaces">;

export const gitServerManifest: ServerManifest<GitKernelDeps> = {
  ...gitManifest,
  provides: [GIT],
  // The git process holds no host: it asks the kernel to run git on the host a call names.
  requires: [KERNEL],
  process: { child: "git" },
  router: (deps, services) => createGitRouter({ ...deps, git: services.require(GIT) }),
};
