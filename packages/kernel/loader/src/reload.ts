import { undefinedIconsMessage } from "./icons.ts";
import type { UserPane } from "./load.ts";
import { paneLog } from "./pane-log.ts";

// @unit loader.reload-pane Rebuild a user pane's client and restart its server, then tell the browser
// The one way a loaded pane takes in an edit, started by `userPane.reload`: it re-reads the pane's
// own config files (`pane-ade.json` and its local override), rebuilds the client bundle, restarts
// the server process and calls `notify` so the browser reloads the pane. The outcome goes to the
// log, and the problems come back so a caller can show them. It does not apply a change to the
// shared entry or package.json, which the kernel already imported; it reports that one as a problem.
export async function reloadUserPane(
  pane: UserPane,
  notify: (panePackageId: string) => void,
): Promise<readonly string[]> {
  const { id } = pane.descriptor;
  const problems = [...pane.reloadConfig(), ...(await pane.reload())];
  if (pane.restartNeeded()) {
    problems.push(
      "src/shared/ or package.json changed, and a reload cannot apply it: restart pane-ade",
    );
  }
  const unknown = pane.undefinedIcons();
  if (unknown.length > 0) problems.push(undefinedIconsMessage(unknown));
  if (problems.length === 0) paneLog(id).info("reloaded");
  for (const problem of problems) paneLog(id).error(`reload: ${problem}`);
  notify(id);
  return problems;
}
