import { trpcMutate, trpcQuery, trpcSend } from "@pane-ade/ui";
import type {
  AcpAnswerParams,
  AcpAnswerQuestionParams,
  AcpForkedSession,
  AcpImage,
  AcpLoadParams,
  AcpOpenParams,
  AcpPaneParams,
  AcpPromptParams,
  AcpQuestionReply,
  AcpQueuedParams,
  AcpReadImageParams,
  AcpSessionInfo,
  AcpSetConfigOptionParams,
  AcpSetModeParams,
  AcpSnapshot,
  AcpSubagentParams,
  AcpSubagentSnapshot,
} from "../shared/index.ts";

/*
 * NOTE: ACP slice of the typed RPC map. Declared in the owning pane so the kernel
 * never names its vocabulary; deleting the pane drops the slice. The router
 * validates every reply with the contract's schemas, so a result has already
 * crossed the wire through zod.
 */
declare module "@pane-ade/ui" {
  interface TrpcQueries {
    "acp.snapshot": { input: AcpPaneParams; output: AcpSnapshot | null };
    "acp.listSessions": { input: AcpPaneParams; output: AcpSessionInfo[] };
    "acp.readImage": { input: AcpReadImageParams; output: AcpImage };
    "acp.subagent": { input: AcpSubagentParams; output: AcpSubagentSnapshot | null };
  }
  interface TrpcMutations {
    "acp.open": { input: AcpOpenParams; output: AcpSnapshot };
    "acp.restart": { input: AcpOpenParams; output: AcpSnapshot };
    "acp.toggleCards": { input: AcpOpenParams; output: AcpSnapshot };
    "acp.load": { input: AcpLoadParams; output: AcpSnapshot };
    "acp.fork": { input: AcpOpenParams; output: AcpForkedSession };
    "acp.dumpSnapshot": { input: AcpOpenParams; output: string };
    "acp.prompt": { input: AcpPromptParams; output: null };
    "acp.cancel": { input: AcpPaneParams; output: null };
    "acp.unqueue": { input: AcpQueuedParams; output: null };
    "acp.sendNow": { input: AcpQueuedParams; output: null };
    "acp.answer": { input: AcpAnswerParams; output: null };
    "acp.answerQuestion": { input: AcpAnswerQuestionParams; output: null };
    "acp.setMode": { input: AcpSetModeParams; output: null };
    "acp.setConfigOption": { input: AcpSetConfigOptionParams; output: null };
    "acp.cancelSubagent": { input: AcpSubagentParams; output: null };
  }
}

// @unit acp.open-client Start the pane's agent session through RPC
export function openSession(workspaceId: string, paneId: string): Promise<AcpSnapshot> {
  // @call acp.method-open The server starts or returns the session
  // @call ui.trpc-mutate Start the session
  return trpcMutate("acp.open", { workspaceId, paneId });
}

// @unit acp.restart-client Start the pane's agent session over through RPC
export function restartSession(workspaceId: string, paneId: string): Promise<AcpSnapshot> {
  // @call acp.method-restart The server drops the stored session and starts a new one
  // @call ui.trpc-mutate Restart the session
  return trpcMutate("acp.restart", { workspaceId, paneId });
}

// @unit acp.toggle-cards-client Turn the chat's cards on or off through RPC
// The session starts again with or without the card tool; a refusal (the agent is mid-turn)
// rejects, and the chat stays as it was.
export function toggleCardsSession(workspaceId: string, paneId: string): Promise<AcpSnapshot> {
  // @call acp.ui-toggle The server flips the pane's cards and starts its session again
  // @call ui.trpc-mutate Toggle the cards
  return trpcMutate("acp.toggleCards", { workspaceId, paneId });
}

// @unit acp.fork-client Fork the chat's session into a copy through RPC
export function forkSession(workspaceId: string, paneId: string): Promise<AcpForkedSession> {
  // @call acp.service-fork The server refuses an agent that cannot fork, or a chat mid-turn
  // @call ui.trpc-mutate Fork the session
  return trpcMutate("acp.fork", { workspaceId, paneId });
}

// @unit acp.load-client Load an earlier session into an empty chat through RPC
export function loadSession(
  workspaceId: string,
  paneId: string,
  picked: Pick<AcpLoadParams, "session" | "cwd" | "agent" | "backend">,
): Promise<AcpSnapshot> {
  // @call acp.method-load The server refuses a chat with messages and an agent that cannot load
  // @call ui.trpc-mutate Load the session
  return trpcMutate("acp.load", { workspaceId, paneId, ...picked });
}

// @unit acp.dump-snapshot-client Write the session's raw snapshot to a file through RPC
export function dumpSnapshot(workspaceId: string, paneId: string): Promise<string> {
  // @call acp.method-dump-snapshot The server writes the file and names its path
  // @call ui.trpc-mutate Dump the snapshot
  return trpcMutate("acp.dumpSnapshot", { workspaceId, paneId });
}

// @unit acp.list-sessions-client List the agent's earlier sessions through RPC
export function listSessions(paneId: string): Promise<AcpSessionInfo[]> {
  // @call acp.session-list The session lists what the agent has
  // @call ui.trpc-query List the sessions
  return trpcQuery("acp.listSessions", { paneId });
}

// @unit acp.read-image-client Read an image file the transcript names through RPC
export function readImage(paneId: string, path: string): Promise<AcpImage> {
  // @call acp.session-read-image The server reads the file inside the agent's directory
  // @call ui.trpc-query Read the image
  return trpcQuery("acp.readImage", { paneId, path });
}

// @unit acp.snapshot-client Read the pane's transcript through RPC
export function readSnapshot(paneId: string): Promise<AcpSnapshot | null> {
  // @call ui.trpc-query Read the transcript
  return trpcQuery("acp.snapshot", { paneId });
}

// @unit acp.prompt-client Send a prompt; a failure is reported once as a toast
export function sendPrompt(
  paneId: string,
  text: string,
  mentions: string[],
  images: AcpImage[],
): void {
  // @call acp.session-prompt The session sends the prompt to the agent
  // @call ui.trpc-send Send the prompt
  trpcSend("acp.prompt", { paneId, text, mentions, images });
}

// @unit acp.cancel-client Stop the running turn
export function cancelTurn(paneId: string): void {
  // @call ui.trpc-send Cancel the turn
  trpcSend("acp.cancel", { paneId });
}

// @unit acp.unqueue-client Take a queued message back
export function unqueueMessage(paneId: string, queuedId: string): void {
  // @call acp.session-unqueue The session drops the queued message
  // @call ui.trpc-send Drop the queued message
  trpcSend("acp.unqueue", { paneId, queuedId });
}

// @unit acp.send-now-client Stop the turn and send a queued message next
export function sendQueuedNow(paneId: string, queuedId: string): void {
  // @call acp.session-send-now The session stops the turn and sends the message
  // @call ui.trpc-send Send the queued message now
  trpcSend("acp.sendNow", { paneId, queuedId });
}

// @unit acp.answer-client Answer a permission prompt
export function answerPermission(paneId: string, entryId: string, optionId: string | null): void {
  // @call acp.session-answer The session passes the answer to the agent
  // @call ui.trpc-send Answer the prompt
  trpcSend("acp.answer", { paneId, entryId, optionId });
}

// @unit acp.answer-question-client Answer or decline a question the agent asked
export function answerQuestion(paneId: string, entryId: string, reply: AcpQuestionReply): void {
  // @call acp.answer-question The session passes the answers to the agent
  // @call ui.trpc-send Answer the question
  trpcSend("acp.answerQuestion", { paneId, entryId, reply });
}

// @unit acp.set-mode-client Switch the agent's mode
export function setMode(paneId: string, modeId: string): void {
  // @call acp.session-set-mode The session asks the agent to switch
  // @call ui.trpc-send Switch the mode
  trpcSend("acp.setMode", { paneId, modeId });
}

// @unit acp.subagent-client Read one subagent of a chat, with its transcript, through RPC
export function readSubagent(
  paneId: string,
  sessionId: string,
): Promise<AcpSubagentSnapshot | null> {
  // @call acp.service-subagent The chat's session returns the subagent it announced
  // @call ui.trpc-query Read the subagent
  return trpcQuery("acp.subagent", { paneId, sessionId });
}

// @unit acp.cancel-subagent-client Ask a subagent to stop its work through RPC
export function cancelSubagent(paneId: string, sessionId: string): void {
  // @call acp.service-cancel-subagent The session sends the cancel, when the subagent allows it
  // @call ui.trpc-send Cancel the subagent
  trpcSend("acp.cancelSubagent", { paneId, sessionId });
}

// @unit acp.set-config-option-client Set one of the session options the agent offered
export function setConfigOption(paneId: string, configId: string, value: string | boolean): void {
  // @call acp.session-set-config-option The session asks the agent to set it
  // @call ui.trpc-send Set the option
  trpcSend("acp.setConfigOption", { paneId, configId, value });
}
