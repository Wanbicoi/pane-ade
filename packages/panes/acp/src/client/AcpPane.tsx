import type { Pane } from "@pane-ade/sdk";
import {
  clientState,
  notify,
  reportError,
  trpcQuery,
  useClientState,
  useFileWorkspaceId,
  usePaneHandlers,
  workbench,
} from "@pane-ade/ui";
import { type ReactElement, useEffect, useMemo } from "react";
import { AcpPaneView } from "./AcpPaneView.tsx";
import {
  answerPermission,
  answerQuestion,
  cancelTurn,
  dumpSnapshot,
  sendPrompt,
  sendQueuedNow,
  setConfigOption,
  setMode,
  toggleCardsSession,
  unqueueMessage,
} from "./api.ts";
import { formatContextBlock } from "./context-block.ts";
import { AgentLinkContext } from "./link-context.ts";
import { type Mention, mentionLabel } from "./mention.ts";
import { allPanes } from "./panes.ts";
import { forkChat, pickSession, restart, start } from "./session.ts";
import { useAcpState } from "./state.ts";
import { findSubagentPane } from "./subagent-state.ts";
import { acpViewState } from "./view-state.ts";

interface Props {
  pane: Pane;
}

const NO_SUBAGENTS: never[] = [];

// @unit acp.pane Chat with the agent behind one pane
// Showing the pane starts its session (the server returns the one that runs), and
// what the agent does arrives on pushes the manifest feeds into the store.
export function AcpPane({ pane }: Props): ReactElement {
  const session = useAcpState((state) => state.panes[pane.id]);
  const subagents = useAcpState((state) => state.subagents[pane.id]) ?? NO_SUBAGENTS;
  // A phone's keyboard covers half the screen, so showing the chat there leaves the box unfocused.
  const focused = useClientState(
    (state) => state.focusedPaneId === pane.id && state.shellMode !== "mobile",
  );
  const workspaceId = useFileWorkspaceId(pane);
  useEffect(() => {
    if (workspaceId === null) return;
    // @call acp.session-start-client Start or return the pane's session
    void start(workspaceId, pane.id);
  }, [workspaceId, pane.id]);

  const workspaceRoot = clientState().workspaces.find(
    (workspace) => workspace.id === workspaceId,
  )?.path;
  const linkOrigin = useMemo(
    () => (workspaceId === null ? undefined : { paneId: pane.id, workspaceId, workspaceRoot }),
    [pane.id, workspaceId, workspaceRoot],
  );

  // @unit acp.copy-context Copy this chat's PANE_ADE_* coordinates to the clipboard
  // For an agent that ran out of credit: the text goes into another chat or a terminal agent.
  const copyContext = async (): Promise<void> => {
    try {
      // @call ui.trpc-query Read the server's address
      const { server } = await trpcQuery("doctor.report", undefined);
      // @call acp.context-block Write the coordinates
      const text = formatContextBlock({
        paneId: pane.id,
        serverHost: server.host,
        serverPort: server.port,
        workspaceRoot,
      });
      await navigator.clipboard.writeText(text);
      notify({ message: "Copied pane-ade context", severity: "info" });
    } catch (error) {
      reportError(error, { source: "acp.copy-context" });
    }
  };

  // @unit acp.pick-mention Ask the user for a file to attach, named from the workspace root
  // The choice is the shell's own file search, so the pane has no file listing of its own.
  const pickFile = async (): Promise<Mention | null> => {
    // @call ui.pick Choose a file
    const chosen = await workbench.pick({ kind: "file" });
    const path = chosen?.value;
    if (typeof path !== "string" || path === "") return null;
    const root = clientState().workspaces.find((workspace) => workspace.id === workspaceId);
    // @call acp.mention-label Name the file from the workspace root
    return { path, label: mentionLabel(path, root?.path) };
  };

  // @unit acp.view-snapshot Open the session's raw snapshot in an editor tab beside the chat
  const viewSnapshot = async (): Promise<void> => {
    if (workspaceId === null) return;
    try {
      // @call acp.dump-snapshot-client Write the snapshot to a file
      const path = await dumpSnapshot(workspaceId, pane.id);
      // @call ui.open Open the file in its registered viewer
      await workbench.open({
        target: { kind: "file", path },
        from: { paneId: pane.id, workspaceId },
        placement: "tab",
      });
    } catch (error) {
      reportError(error, { source: "acp.view-snapshot" });
    }
  };

  // @unit acp.open-subagent Open a subagent's viewer in a split beside the chat, or focus the one already open
  // The viewer opens once per subagent: a pane of this chat's subagent type with the same session
  // is focused instead. The kernel only reuses singleton pane types, so this lookup keys on the session.
  const openSubagent = async (sessionId: string): Promise<void> => {
    if (workspaceId === null) return;
    try {
      const existing = findSubagentPane(allPanes(), pane.id, sessionId);
      if (existing) {
        workbench.focusPane(existing.id);
        return;
      }
      await workbench.open({
        target: { kind: "pane", type: "subagent", config: { parentPane: pane.id, sessionId } },
        from: { paneId: pane.id, workspaceId },
        placement: "split",
      });
    } catch (error) {
      reportError(error, { source: "acp.open-subagent" });
    }
  };

  // The header's buttons call these by name; the body's own retry uses the restart.
  const restartSession = (): void => {
    if (workspaceId !== null) void restart(workspaceId, pane.id);
  };
  usePaneHandlers(pane.id, {
    pickSession: () =>
      pickSession(pane, { inChat: true }).catch((error: unknown) =>
        reportError(error, { source: "acp.history" }),
      ),
    copyContext: () => void copyContext(),
    viewSnapshot: () => void viewSnapshot(),
    restart: restartSession,
    toggleCards: () => {
      if (workspaceId === null) return;
      // @call acp.toggle-cards-client Turn the cards on or off; the session's pushes refill the chat
      toggleCardsSession(workspaceId, pane.id).catch((error: unknown) =>
        reportError(error, { source: "acp.cards" }),
      );
    },
    fork: () => {
      if (workspaceId === null) return;
      forkChat(pane, workspaceId).catch((error: unknown) =>
        reportError(error, { source: "acp.fork" }),
      );
    },
  });

  // @call acp.view-state Pick loading, error or the conversation
  // @call acp.pane-view Render the chat
  // @call acp.prompt-client Send a prompt
  // @call acp.cancel-client Stop the running turn
  // @call acp.unqueue-client Take a queued message back
  // @call acp.send-now-client Stop the turn and send a queued message next
  // @call acp.answer-client Answer a permission prompt
  // @call acp.answer-question-client Answer the agent's question
  // @call acp.set-mode-client Switch the agent's mode
  // @call acp.config-option-picker Show the options and let the user choose one
  // @call acp.set-config-option-client Set the option
  // @call acp.mode-picker Show the mode and let the user switch it
  // @call acp.restart-session Start a new session
  // @call acp.history-picker Let the user pick an earlier session
  // @call acp.copy-context Copy the chat's PANE_ADE_* coordinates
  return (
    <AgentLinkContext value={linkOrigin}>
      <AcpPaneView
        paneId={pane.id}
        state={acpViewState(session)}
        focused={focused}
        onSend={(text, mentions, images) => sendPrompt(pane.id, text, mentions, images)}
        onPickFile={pickFile}
        onCancel={() => cancelTurn(pane.id)}
        onUnqueue={(queuedId) => unqueueMessage(pane.id, queuedId)}
        onSendNow={(queuedId) => sendQueuedNow(pane.id, queuedId)}
        onAnswer={(entryId, optionId) => answerPermission(pane.id, entryId, optionId)}
        onReplyQuestion={(entryId, reply) => answerQuestion(pane.id, entryId, reply)}
        onSetMode={(modeId) => setMode(pane.id, modeId)}
        onSetConfig={(configId, value) => setConfigOption(pane.id, configId, value)}
        onRestart={restartSession}
        subagents={subagents}
        onOpenSubagent={(sessionId) => void openSubagent(sessionId)}
      />
    </AgentLinkContext>
  );
}
