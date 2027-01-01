import { barConfigSchema, DEFAULT_BAR } from "@pane-ade/core";
import { parseWithSchema } from "@pane-ade/sdk";
import { useClient, useClientState } from "@pane-ade/ui";
import { composeDefaultBar, type ResolvedBar } from "../bar/defaultBar.ts";

// @unit client.use-mobile-bar Resolve the bar the mobile view draws, each command entry carrying the view's workspace
// The entries come from the `mobile` region of the dock's bar pane, or from the
// commands and widgets that place themselves on `mobile` when it names none. A
// command entry gets the workspace the view shows as its `workspaceId` argument,
// so a preview on the desktop steps its own view.
export function useMobileBar(workspaceId: string | null): ResolvedBar {
  const runtime = useClient();
  const barPane = useClientState((s) => s.surfacePanes.find((pane) => pane.type === "bar"));
  const config = parseWithSchema(barConfigSchema, barPane?.config) ?? DEFAULT_BAR;
  // @call client.bar-default-entries Compose the mobile entries
  const bar = composeDefaultBar(config, runtime.commandMeta, runtime.barWidgets);
  return {
    ...bar,
    mobile: bar.mobile.map((entry) =>
      "command" in entry ? { ...entry, args: { ...entry.args, workspaceId } } : entry,
    ),
  };
}
