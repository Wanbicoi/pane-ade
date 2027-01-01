import { type BarEntry, barConfigSchema, DEFAULT_BAR } from "@pane-ade/core";
import { parseWithSchema } from "@pane-ade/sdk";
import { useClient, useClientState } from "@pane-ade/ui";
import { composeMobileBar, type ResolvedBar } from "../bar/defaultBar.ts";

function withWorkspace(entries: readonly BarEntry[], workspaceId: string | null): BarEntry[] {
  return entries.map((entry) =>
    "command" in entry ? { ...entry, args: { ...entry.args, workspaceId } } : entry,
  );
}

// @unit client.use-mobile-bar Resolve the bar the mobile view draws, each command entry carrying the view's workspace
// The entries come from the `mobile` bar of the dock's bar pane, or from the
// commands and widgets that place themselves on the mobile view when it names
// none. A command entry gets the workspace the view shows as its `workspaceId`
// argument, so a preview on the desktop steps its own view.
export function useMobileBar(workspaceId: string | null): ResolvedBar {
  const runtime = useClient();
  const barPane = useClientState((s) => s.surfacePanes.find((pane) => pane.type === "bar"));
  const config = parseWithSchema(barConfigSchema, barPane?.config) ?? DEFAULT_BAR;
  // @call client.bar-mobile-entries Compose the mobile entries
  const bar = composeMobileBar(config, runtime.commandMeta, runtime.barWidgets);
  return {
    left: withWorkspace(bar.left, workspaceId),
    center: withWorkspace(bar.center, workspaceId),
    right: withWorkspace(bar.right, workspaceId),
  };
}
