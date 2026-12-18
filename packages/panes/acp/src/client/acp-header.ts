import type { PaneHeader, PaneHeaderAction } from "@pane-ade/sdk/client";
import { type Pane, runPaneHandler } from "@pane-ade/ui";
import { chatTitle } from "./chat-title.ts";
import { statusCanList } from "./panes.ts";
import { useAcpState } from "./state.ts";
import { acpViewState } from "./view-state.ts";

// @unit acp.pane-acp-header The session's title and its earlier-sessions, fork, copy, snapshot and new-session buttons in the pane header
// Shown while the chat is ready. The body hands the actions the handlers they call.
export function useAcpHeader(pane: Pane): PaneHeader | undefined {
  const session = useAcpState((state) => state.panes[pane.id]);
  if (pane.type !== "acp") return undefined;
  const view = acpViewState(session);
  if (view.kind !== "ready") return undefined;
  const { status } = view;
  // @call acp.chat-title Name the chat by its session
  const heading = chatTitle(status);
  const actions: PaneHeaderAction[] = [];
  if (status.canList === true) {
    actions.push({
      id: "earlier-sessions",
      label: "Earlier sessions",
      icon: "history",
      disabled: !statusCanList(status),
      // @call acp.history-picker Let the user pick an earlier session
      onSelect: () => runPaneHandler(pane.id, "pickSession"),
    });
  }
  actions.push(
    {
      id: "copy-context",
      label: "Copy pane-ade context",
      icon: "copy",
      // @call acp.copy-context Copy the chat's PANE_ADE_* coordinates
      onSelect: () => runPaneHandler(pane.id, "copyContext"),
    },
    {
      id: "view-snapshot",
      label: "View raw snapshot in editor",
      icon: "file-json",
      // @call acp.view-snapshot Open the session's raw snapshot in an editor tab
      onSelect: () => runPaneHandler(pane.id, "viewSnapshot"),
    },
    ...(status.canFork === true
      ? [
          {
            id: "fork-chat",
            label: "Fork chat",
            icon: "git-fork",
            disabled: status.state !== "ready" || view.entries.length === 0,
            // @call acp.fork-chat Fork the chat's session and open the copy in a new chat
            onSelect: () => runPaneHandler(pane.id, "fork"),
          },
        ]
      : []),
    {
      id: "new-session",
      label: "Start a new session",
      icon: "message-square-plus",
      // @call acp.restart-session Start a new session
      onSelect: () => runPaneHandler(pane.id, "restart"),
    },
  );
  return { title: heading, actions };
}
