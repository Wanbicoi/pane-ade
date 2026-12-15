import type { PaneHeader } from "@pane-ade/sdk/client";
import { type Pane, runCommand, useClientState } from "@pane-ade/ui";

// @unit client.workspaces-header The workspaces pane's title and its mobile-view switch in its pane header
// The switch is checked while this device shows the mobile view.
export function useWorkspacesHeader(pane: Pane): PaneHeader | undefined {
  const mobileShell = useClientState((s) => s.shellMode === "mobile");
  if (pane.type !== "workspaces") return undefined;
  return {
    title: "workspaces",
    actions: [
      {
        id: "mobile-view",
        label: "Mobile view",
        icon: mobileShell ? "smartphone" : "monitor",
        checked: mobileShell,
        // @call ui.toggle-mobile-view Pin the other layout on this device
        onSelect: () => runCommand("shell.toggleMobileView"),
      },
    ],
  };
}
