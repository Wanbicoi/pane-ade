import { workbench } from "./workbench.ts";

// @unit ui.pick-file Ask the user for a file and show it in a new pane of one type
// The choice comes from the shell search's `file` results; the pane type is the
// caller's own. Nothing opens when the user gives up.
export async function openPickedFile(
  paneType: string,
  extensions?: readonly string[],
): Promise<void> {
  // @call ui.pick Choose a file
  const chosen = await workbench.pick({
    kind: "file",
    ...(extensions ? { options: { extensions } } : {}),
  });
  const path = chosen?.value;
  if (typeof path !== "string" || path === "") return;
  // @call ui.open Create the pane for the chosen file
  void workbench.open({
    target: { kind: "pane", type: paneType, config: { path } },
    duplicate: true,
  });
}
