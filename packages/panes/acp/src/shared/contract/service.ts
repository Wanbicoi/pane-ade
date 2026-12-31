import type {
  AcpCommand,
  AcpConfigOption,
  AcpEntry,
  AcpForkedSession,
  AcpImage,
  AcpModes,
  AcpOpenOptions,
  AcpQuestionReply,
  AcpSessionInfo,
  AcpSnapshot,
  AcpStatus,
  AcpSubagent,
  AcpSubagentSnapshot,
  AcpUsage,
} from "./types.ts";

/**
 * What the ACP pane offers other panes: one agent session per pane id, its
 * transcript, and the requests the agent makes of the kernel.
 */
export interface AcpService {
  /** Start the pane's session, continuing the stored one when the agent can. Idempotent while it runs. */
  open(paneId: string, options: AcpOpenOptions): Promise<AcpSnapshot>;
  /** Drop the stored session and start a fresh one. */
  restart(paneId: string, options: AcpOpenOptions): Promise<AcpSnapshot>;
  /**
   * Start the pane's agent again with `options`, continuing the session it runs, so a change that
   * only a session's start can carry (the card tool) takes effect. Refused while a turn runs.
   */
  reopen(paneId: string, options: AcpOpenOptions): Promise<AcpSnapshot>;
  /**
   * Start the pane on `options.session`, an earlier session of its agent. Refused while the chat has
   * messages, and when the agent cannot load the session.
   */
  load(paneId: string, options: AcpOpenOptions): Promise<AcpSnapshot>;
  fork(paneId: string): Promise<AcpForkedSession>;
  /** The agent's earlier sessions in every directory, newest first; empty when it cannot list. */
  listSessions(paneId: string): Promise<AcpSessionInfo[]>;
  snapshot(paneId: string): Promise<AcpSnapshot | null>;
  /**
   * Send a user prompt. The turn runs on; progress arrives as entries and status.
   * While a turn runs the prompt joins the queue (`status.queued`) and is sent when the turn ends.
   * `mentions` are files the prompt refers to, as absolute paths inside the agent's directory;
   * each goes to the agent as a link it can read. `images` go as image blocks, and only to an
   * agent that said it takes them; for any other the prompt is refused.
   */
  prompt(paneId: string, text: string, mentions: string[], images: AcpImage[]): Promise<void>;
  cancel(paneId: string): Promise<void>;
  /** Drop a message that waits in the queue. An id that is gone is ignored. */
  unqueue(paneId: string, queuedId: string): Promise<void>;
  /** Stop the running turn and send this queued message as the next one. */
  sendNow(paneId: string, queuedId: string): Promise<void>;
  /** Answer a permission entry with an option id, or `null` to cancel it. */
  answer(paneId: string, entryId: string, optionId: string | null): Promise<void>;
  /** Switch the agent to one of the modes it offered; any other id is refused. */
  setMode(paneId: string, modeId: string): Promise<void>;
  /**
   * Set one of the session options the agent offered, by id, to a value it offered
   * (or on/off for a boolean option). Any other id or value is refused.
   */
  setConfigOption(paneId: string, configId: string, value: string | boolean): Promise<void>;
  /** The subagent a chat's agent announced, with its transcript; null when the chat does not know it. */
  subagent(paneId: string, sessionId: string): Promise<AcpSubagentSnapshot | null>;
  /** Ask a subagent to stop its work. Refused unless the subagent advertised a cancel. */
  cancelSubagent(paneId: string, sessionId: string): Promise<void>;
  /** Answer a question entry (the agent's question tool, or an MCP form), or decline it. */
  answerQuestion(paneId: string, entryId: string, reply: AcpQuestionReply): Promise<void>;
  /**
   * The bytes of an image file inside the agent's directory, for a transcript that names it by path.
   * A path outside the directory, a file that is not a png, jpeg, gif or webp image, and one over
   * the size cap are refused.
   */
  readImage(paneId: string, path: string): Promise<AcpImage>;
  /** Stop the agent and forget the pane's stored session. */
  close(paneId: string): Promise<void>;
  onEntry(handler: (event: { paneId: string; entry: AcpEntry }) => void): () => void;
  onStatus(handler: (event: { paneId: string; status: AcpStatus }) => void): () => void;
  /** The commands the agent offers changed; it sends the full list each time. */
  onCommands(handler: (event: { paneId: string; commands: AcpCommand[] }) => void): () => void;
  /** The agent's modes, or the mode it is in, changed. */
  onModes(handler: (event: { paneId: string; modes: AcpModes | null }) => void): () => void;
  /** The agent's session options, or one of their values, changed; it sends the full list each time. */
  onConfigOptions(
    handler: (event: { paneId: string; configOptions: AcpConfigOption[] }) => void,
  ): () => void;
  /** The agent reported how much of its context window is in use. */
  onUsage(handler: (event: { paneId: string; usage: AcpUsage | null }) => void): () => void;
  /** The chat's subagents changed; the agent sends the full list each time. */
  onSubagents(handler: (event: { paneId: string; subagents: AcpSubagent[] }) => void): () => void;
  /** A subagent's transcript gained or changed an entry. */
  onSubagentEntry(
    handler: (event: { paneId: string; sessionId: string; entry: AcpEntry }) => void,
  ): () => void;
  /** The transcript is now exactly these entries: empty when a session starts over, whole after a replay. */
  onEntries(handler: (event: { paneId: string; entries: AcpEntry[] }) => void): () => void;
}
