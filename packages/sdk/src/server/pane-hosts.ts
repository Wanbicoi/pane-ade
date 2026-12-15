import { type Host, LOCAL_HOST_ID } from "@pane-ade/core";
import { createLocalHost } from "@pane-ade/core/local-host";
import { type KernelService, kernelHost } from "../shared/kernel.ts";

// @unit sdk.pane-hosts Give a pane process the host a workspace runs on, by the host's name
// This machine's host is the process's own: what it starts is its child, so it ends with the
// process, its output never crosses a channel, and it starts from the environment the process
// was given (which carries the server's address, for a shell to find it). Another host is the
// kernel's to run: one per name for the life of the process, each subscribing to the kernel's
// events once, a lost connection the kernel's to repair on the next call. A host that cannot
// be reached is forgotten, so the next ask tries again.
/** @public For pane processes that start processes or watch files on their workspace's host. */
export function createPaneHosts(
  kernel: Pick<KernelService, "hostCall" | "onHostEvent">,
): (hostId: string) => Promise<Host> {
  const here = createLocalHost();
  const hosts = new Map<string, Promise<Host>>();
  return (hostId) => {
    if (hostId === LOCAL_HOST_ID) return Promise.resolve(here);
    let host = hosts.get(hostId);
    if (!host) {
      host = kernelHost(kernel, hostId);
      hosts.set(hostId, host);
      host.catch(() => hosts.delete(hostId));
    }
    return host;
  };
}
