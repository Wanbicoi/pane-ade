import { KERNEL, kernelHost } from "@pane-ade/sdk";
import { defineServerPane, provideService } from "@pane-ade/sdk/server";
import { GIT } from "../shared/contract/index.ts";
import { createGitService } from "./service.ts";

/*
 * The git service's own process. The kernel starts this file through the same
 * host user panes use and keeps a contract-typed proxy in its registry. The process
 * holds no host: it runs git on the host a call names by asking the kernel.
 */
/** @public Loaded by path in a child process, never imported. */
export default defineServerPane({
  services: (ctx) => [
    provideService(
      GIT,
      createGitService((hostId) => kernelHost(ctx.services.get(KERNEL), hostId)),
    ),
  ],
});
