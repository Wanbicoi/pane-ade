import { errorMessage, type Pane } from "@pane-ade/sdk";
import { clientState, fileWorkspaceId, reportError, workbench } from "@pane-ade/ui";
import { forkSession, loadSession, openSession, readSnapshot, restartSession } from "./api.ts";
import { ACP_SESSION_KIND, isPickedSession } from "./history.ts";
import { allPanes, canListSessions, type Launch, paneLaunch, sessionKey } from "./panes.ts";
import { forgetScroll } from "./scroll-memory.ts";
import { useAcpState } from "./state.ts";

/**
 * NOTE: Every pane the client knows: the active workspace's, the other workspaces' it has
 * loaded, and the dock's. A pane moved into the dock leaves the first list, so a check
 * against the workspace's panes alone would take it for closed.
 */
function knownPaneIds(): Set<string> {
  return new Set(allPanes().map((pane) => pane.id));
}

/** NOTE: A reply for a pane that closed meanwhile must not bring its state back. */
function isOpen(paneId: string): boolean {
  return knownPaneIds().has(paneId);
}

// @unit acp.forget-closed-panes Drop the conversation of a pane that is gone
// A pane that merely moved (into the dock, another stack) is still known and keeps its own.
export function forgetClosed(): void {
  const known = knownPaneIds();
  const store = useAcpState.getState();
  for (const paneId of Object.keys(store.panes)) if (!known.has(paneId)) store.forget(paneId);
  // @call acp.forget-scroll Drop the remembered position of the closed panes
  forgetScroll(known);
}

// @unit acp.session-start-client Start the pane's session and show what it returns
// Pushes may already have filled the store by the time the reply lands (the agent
// replays a stored conversation while it starts), so a reply never overwrites a
// session the store already knows; the pushes that follow keep it current.
export function start(workspaceId: string, paneId: string): Promise<void> {
  const store = useAcpState.getState();
  // @call acp.open-client Start the session
  return openSession(workspaceId, paneId)
    .then((snapshot) => {
      if (isOpen(paneId) && useAcpState.getState().panes[paneId]?.status == null) {
        store.setSnapshot(paneId, snapshot);
      }
    })
    .catch((error: unknown) => {
      if (isOpen(paneId)) store.setError(paneId, errorMessage(error));
    });
}

// @unit acp.restart-session Drop the stored session and start a new one
// The pane shows an empty, starting conversation at once; the pushes of the new session
// fill it, so the reply only has to report a failure to start.
export function restart(workspaceId: string, paneId: string): Promise<void> {
  const store = useAcpState.getState();
  store.beginRestart(paneId);
  // @call acp.restart-client Start the session over
  return restartSession(workspaceId, paneId)
    .then(() => undefined)
    .catch((error: unknown) => {
      if (isOpen(paneId)) store.setError(paneId, errorMessage(error));
    });
}

function paneShowing(picked: Launch & { sessionId: string }): string | undefined {
  const wanted = sessionKey(picked, picked.sessionId);
  for (const pane of allPanes()) {
    const shown = useAcpState.getState().panes[pane.id]?.status?.sessionId;
    if (shown === undefined) continue;
    const launch = paneLaunch(pane);
    if (launch !== null && sessionKey(launch, shown) === wanted) return pane.id;
  }
  return undefined;
}

// @unit acp.history-picker Let the user open one of the agent's earlier sessions
// The choice is the shell's own search, fed by every chat that can list, so the pane has no
// list of its own and every agent's sessions are offered. A session some pane already shows is
// focused there. Picked from an empty chat, the session loads into that chat; any other pick
// opens a new chat that starts from it, in the directory the session ran in and on the backend
// its row named, since that agent alone can load its id. Giving up changes nothing. `pane` is
// the chat the user asked from, which only has to be able to list; `inChat` is set by the
// chat's own history button, the command from the palette leaves it out.
export async function pickSession(pane: Pane, options: { inChat?: boolean } = {}): Promise<void> {
  const status = useAcpState.getState().panes[pane.id]?.status;
  if (!canListSessions(pane, status)) {
    reportError("This agent chat cannot list earlier sessions right now", {
      severity: "warning",
      source: "acp.history",
    });
    return;
  }
  // @call ui.pick Choose an earlier session
  const chosen = await workbench.pick({
    kind: ACP_SESSION_KIND,
    options: { placeholder: "search every agent's sessions…" },
  });
  const value = chosen?.value;
  if (!isPickedSession(value)) return;
  const shown = paneShowing(value);
  if (shown !== undefined) {
    // @call ui.focus-pane Go to the pane that already shows the session
    workbench.focusPane(shown);
    return;
  }
  const workspaceId = fileWorkspaceId(clientState(), pane);
  if (options.inChat === true && isEmptyChat(pane) && workspaceId !== null) {
    // @call acp.load-client Load the session into the empty chat
    await loadSession(workspaceId, pane.id, {
      session: value.sessionId,
      cwd: value.cwd,
      ...launchOf(value),
    }).catch((error: unknown) => reportError(error, { source: "acp.history" }));
    return;
  }
  // @call ui.open Open a new chat pane that continues the session
  // The new chat is placed where a new chat goes; the picker names no source, since the focused
  // pane may be the palette, a stale copy, or any pane the user was not in.
  await workbench.open({
    target: {
      kind: "pane",
      type: "acp",
      config: { cwd: value.cwd, session: value.sessionId, ...launchOf(value) },
    },
    duplicate: true,
  });
}

// @unit acp.fork-chat Fork the chat's session and open the copy in a new chat
export async function forkChat(pane: Pane, workspaceId: string): Promise<void> {
  // @call acp.fork-client Fork the session the chat runs
  const forked = await forkSession(workspaceId, pane.id);
  // @call ui.open Open the copy in a new chat, with the agent the chat ran with
  await workbench.open({
    target: {
      kind: "pane",
      type: "acp",
      config: { cwd: forked.cwd, session: forked.sessionId, ...launchOf(paneLaunch(pane) ?? {}) },
    },
    duplicate: true,
  });
}

/** The agent and backend a picked session's row names; a row from the default agent names neither. */
function launchOf(picked: Launch): Launch {
  return {
    ...(picked.agent === undefined ? {} : { agent: picked.agent }),
    ...(picked.backend === undefined ? {} : { backend: picked.backend }),
  };
}

/** A chat nothing was said in yet: it is ready and holds no entries, so it can take a session. */
function isEmptyChat(pane: Pane): boolean {
  const shown = useAcpState.getState().panes[pane.id];
  return shown?.status?.state === "ready" && shown.entries.length === 0;
}

// @unit acp.resync-sessions Read every known transcript again after a reconnect, and start the sessions a server restart dropped
// A push sent while the socket was down is gone, so the store takes the server's word.
// A pane the server has no session for lost it with a server restart, and nothing else
// would start it again while the pane stays mounted, so it starts here.
export async function resync(): Promise<void> {
  const store = useAcpState.getState();
  await Promise.all(
    Object.keys(store.panes).map((paneId) =>
      // @call acp.snapshot-client Read the transcript
      readSnapshot(paneId)
        .then((snapshot) => {
          if (!isOpen(paneId)) return;
          if (snapshot) {
            store.setSnapshot(paneId, snapshot);
            return;
          }
          const pane = allPanes().find((open) => open.id === paneId);
          // @call acp.session-start-client Start the session the restart dropped
          const workspaceId = pane ? fileWorkspaceId(clientState(), pane) : null;
          if (workspaceId !== null) return start(workspaceId, paneId);
        })
        .catch((error: unknown) => {
          if (isOpen(paneId)) store.setError(paneId, errorMessage(error));
        }),
    ),
  );
}
