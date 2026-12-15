import { hostChoices, hostParam, namedHost } from "./hosts.ts";
import { trpcSend } from "./trpc.ts";
import { workbench } from "./workbench.ts";

// @unit ui.add-workspace-by-pick Pick a host, then a folder on it, and add it as a workspace
// A command that names a host (`args.host`) skips the host step. Without one, the user
// chooses among the hosts the config lists, unless it lists none (then no host is named
// and the server uses its default). Both choices are one pick session, so the picker
// stays open between them and closes when the chain ends, however it ends. The folder
// choice comes from the shell search's `folder` results, which complete the folders of
// the host asked about.
export async function addWorkspaceByPick(named?: string): Promise<void> {
  // @call ui.pick-session Pick the host, then the folder
  const added = await workbench.pickSession(async (pick) => {
    let host = named;
    // @call ui.host-choices List the hosts there are to choose from
    if (host === undefined && hostChoices().length > 1) {
      host = namedHost((await pick({ kind: "host" }))?.value);
      if (host === undefined) return null;
    }
    const chosen = await pick({
      kind: "folder",
      ...(host === undefined ? {} : { options: { host } }),
    });
    const path = chosen?.value;
    return typeof path === "string" && path !== "" ? { path, host } : null;
  });
  // @call server.app-add-workspace Add the workspace
  if (added) trpcSend("workspace.create", { path: added.path, ...hostParam(added.host) });
}
