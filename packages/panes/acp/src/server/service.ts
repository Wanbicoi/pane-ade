import { type Host, PaneAdeError } from "@pane-ade/sdk";
import type {
  AcpCommand,
  AcpConfigOption,
  AcpEntry,
  AcpModes,
  AcpOpenOptions,
  AcpService,
  AcpSnapshot,
  AcpStatus,
  AcpSubagent,
  AcpSubagentSnapshot,
  AcpUsage,
} from "../shared/contract/index.ts";
import { waitsOnUser } from "../shared/waits-on-user.ts";
import type { AgentConnector } from "./backend.ts";
import { AcpSession, type SessionEvents, type SessionStart } from "./session.ts";
import type { SessionStore } from "./store.ts";

interface AcpServiceDeps {
  connect: AgentConnector;
  hostFor: (hostId: string) => Promise<Host>;
  store: SessionStore;
  log(level: "info" | "warn" | "error", message: string): void;
}

class Listeners<T> {
  private readonly handlers = new Set<(event: T) => void>();

  add(handler: (event: T) => void): () => void {
    this.handlers.add(handler);
    return () => void this.handlers.delete(handler);
  }

  emit(event: T): void {
    for (const handler of this.handlers) handler(event);
  }
}

// @unit acp.service The ACP service: one agent session per pane
export function createAcpService(deps: AcpServiceDeps): AcpService {
  const sessions = new Map<string, AcpSession>();
  const entries = new Listeners<{ paneId: string; entry: AcpEntry }>();
  const statuses = new Listeners<{ paneId: string; status: AcpStatus }>();
  const commands = new Listeners<{ paneId: string; commands: AcpCommand[] }>();
  const modes = new Listeners<{ paneId: string; modes: AcpModes | null }>();
  const configOptions = new Listeners<{ paneId: string; configOptions: AcpConfigOption[] }>();
  const usages = new Listeners<{ paneId: string; usage: AcpUsage | null }>();
  const transcripts = new Listeners<{ paneId: string; entries: AcpEntry[] }>();
  const subagentLists = new Listeners<{ paneId: string; subagents: AcpSubagent[] }>();
  const subagentEntries = new Listeners<{ paneId: string; sessionId: string; entry: AcpEntry }>();

  const eventsFor = (paneId: string): SessionEvents => ({
    entry: (entry) => entries.emit({ paneId, entry }),
    status: (status) => statuses.emit({ paneId, status }),
    commands: (list) => commands.emit({ paneId, commands: list }),
    modes: (state) => modes.emit({ paneId, modes: state }),
    configOptions: (list) => configOptions.emit({ paneId, configOptions: list }),
    usage: (usage) => usages.emit({ paneId, usage }),
    entries: (list) => transcripts.emit({ paneId, entries: list }),
    subagents: (subagents) => subagentLists.emit({ paneId, subagents }),
    subagentEntry: (sessionId, entry) => subagentEntries.emit({ paneId, sessionId, entry }),
  });

  const need = (paneId: string): AcpSession => {
    const session = sessions.get(paneId);
    if (!session) throw new PaneAdeError(`no agent session for pane ${paneId}`);
    return session;
  };

  const begin = async (
    paneId: string,
    options: AcpOpenOptions,
    start: SessionStart,
  ): Promise<AcpSnapshot> => {
    sessions.get(paneId)?.dispose({ discard: true });
    const session = new AcpSession(paneId, options, { ...deps, events: eventsFor(paneId) });
    sessions.set(paneId, session);
    await session.start(start);
    return session.snapshot();
  };

  return {
    // @unit acp.service-open Start a pane's session, or return the one that runs
    async open(paneId, options) {
      const running = sessions.get(paneId);
      const state = running?.snapshot().status.state;
      if (running && state !== "error" && state !== "closed") return running.snapshot();
      return begin(paneId, options, { kind: "stored" });
    },
    // @unit acp.service-restart Forget the stored session and start a fresh one
    async restart(paneId, options) {
      await deps.store.delete(paneId);
      return begin(paneId, options, { kind: "new" });
    },
    // @unit acp.service-reopen Start the pane's agent again on the session it runs, with new options
    // The stored session is kept, so the agent loads it and replays the conversation; only the
    // start's options change. A running turn would be cut off, and an open question or permission
    // prompt declined, so either is refused instead, before anything changes.
    async reopen(paneId, options) {
      const running = sessions.get(paneId)?.snapshot();
      if (running?.status.state === "busy") {
        throw new PaneAdeError("wait for the agent to finish its turn");
      }
      // @call acp.waits-on-user An open prompt keeps the session as it is
      if (running !== undefined && waitsOnUser(running.entries)) {
        throw new PaneAdeError("answer or dismiss the agent's question first");
      }
      return begin(paneId, options, { kind: "stored" });
    },
    // @unit acp.service-load Start an empty chat on an earlier session, which the agent must load
    async load(paneId, options) {
      const running = sessions.get(paneId)?.snapshot();
      if (running && running.entries.length > 0) {
        throw new PaneAdeError("this chat has messages, so it cannot take an earlier session");
      }
      await deps.store.delete(paneId);
      const snapshot = await begin(paneId, options, { kind: "stored" });
      if (!snapshot.status.resumed) {
        throw new PaneAdeError(`this agent cannot load session ${options.session ?? ""}`);
      }
      return snapshot;
    },
    // @unit acp.service-fork Fork the pane's session into a new one, which the caller opens in a new chat
    async fork(paneId) {
      // @call acp.session-fork Fork the session the pane runs
      return need(paneId).fork();
    },
    async listSessions(paneId) {
      // @call acp.session-list List the agent's earlier sessions
      return need(paneId).listSessions();
    },
    async snapshot(paneId) {
      return sessions.get(paneId)?.snapshot() ?? null;
    },
    async prompt(paneId, text, mentions, images) {
      await need(paneId).prompt(text, mentions, images);
    },
    async cancel(paneId) {
      await need(paneId).cancel();
    },
    async unqueue(paneId, queuedId) {
      need(paneId).unqueue(queuedId);
    },
    async sendNow(paneId, queuedId) {
      await need(paneId).sendNow(queuedId);
    },
    async readImage(paneId, path) {
      // @call acp.session-read-image Read the image
      return need(paneId).readImage(path);
    },
    async answer(paneId, entryId, optionId) {
      need(paneId).answer(entryId, optionId);
    },
    async setMode(paneId, modeId) {
      await need(paneId).setMode(modeId);
    },
    async setConfigOption(paneId, configId, value) {
      await need(paneId).setConfigOption(configId, value);
    },
    async answerQuestion(paneId, entryId, reply) {
      need(paneId).answerQuestion(entryId, reply);
    },
    // @unit acp.service-subagent Read a subagent the chat's agent announced, with its transcript
    async subagent(paneId, sessionId): Promise<AcpSubagentSnapshot | null> {
      return sessions.get(paneId)?.subagentSnapshot(sessionId) ?? null;
    },
    // @unit acp.service-cancel-subagent Ask a subagent to stop its work, when it advertised a cancel
    async cancelSubagent(paneId, sessionId) {
      // @call acp.session-cancel-subagent The session sends the cancel to the child
      await need(paneId).cancelSubagent(sessionId);
    },
    // @unit acp.service-close Stop a pane's agent and forget its stored session
    async close(paneId) {
      sessions.get(paneId)?.dispose();
      sessions.delete(paneId);
      await deps.store.delete(paneId);
    },
    onEntry: (handler) => entries.add(handler),
    onStatus: (handler) => statuses.add(handler),
    onCommands: (handler) => commands.add(handler),
    onModes: (handler) => modes.add(handler),
    onConfigOptions: (handler) => configOptions.add(handler),
    onUsage: (handler) => usages.add(handler),
    onEntries: (handler) => transcripts.add(handler),
    onSubagents: (handler) => subagentLists.add(handler),
    onSubagentEntry: (handler) => subagentEntries.add(handler),
  };
}
