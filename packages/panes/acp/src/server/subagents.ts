import type { SessionMessage, SessionUpdate, SubagentUpdate } from "@agentclientprotocol/sdk";
import type {
  AcpConfigOption,
  AcpEntry,
  AcpSubagent,
  AcpSubagentSnapshot,
} from "../shared/contract/index.ts";
import { Transcript } from "./transcript.ts";

type ContentBlock = Extract<SessionUpdate, { sessionUpdate: "session_message_chunk" }>["content"];

/** A message on a child: the role it takes in the child's transcript, once a message names the child's end, and its chunks that came first. */
interface Stream {
  role: "user" | "agent" | undefined;
  early: ContentBlock[];
}

/** The role a session message takes in a child's transcript: the child received it (user) or sent it (agent). */
function messageRole(sessionId: string, update: SessionMessage): Stream["role"] {
  if (update.recipientSessionId === sessionId) return "user";
  if (update.senderSessionId === sessionId) return "agent";
  return undefined;
}

function chunkAs(role: "user" | "agent", messageId: string, content: ContentBlock): SessionUpdate {
  return role === "user"
    ? { sessionUpdate: "user_message_chunk", messageId, content }
    : { sessionUpdate: "agent_message_chunk", messageId, content };
}

interface Child {
  parentSessionId: string;
  title: string | undefined;
  description: string | undefined;
  state: string | undefined;
  cancellable: boolean;
  cwd: string | undefined;
  configOptions: AcpConfigOption[];
}

// @unit acp.subagent-model Keep the subagents a chat's agent announced, what each reports, and its transcript
// A subagent is a child session the agent runs for the chat. The client may not send it a
// prompt or resume it; it watches the child's updates, and it may cancel the child only when
// the child advertised a cancel. An announcement is a patch: an omitted field keeps its value,
// `null` clears it. A child's transcript is kept apart from the chat's, so the chat never shows it.
export class SubagentModel {
  private readonly children = new Map<string, Child>();
  private readonly transcripts = new Map<string, Transcript>();
  /** The messages of each child, by child session id and then by message id, until their chunks have a role. */
  private readonly streams = new Map<string, Map<string, Stream>>();

  /** Whether the session is a child this chat announced. */
  isChild(sessionId: string): boolean {
    return this.children.has(sessionId);
  }

  // @unit acp.subagent-announce Record a subagent_update: announce a child, or patch what it reports
  announce(parentSessionId: string, update: SubagentUpdate): AcpSubagent {
    const id = update.sessionId;
    const previous = this.children.get(id);
    const child: Child = {
      parentSessionId: previous?.parentSessionId ?? parentSessionId,
      title: update.title === undefined ? previous?.title : (update.title ?? undefined),
      description:
        update.description === undefined
          ? previous?.description
          : (update.description ?? undefined),
      state: update.state === undefined ? previous?.state : (update.state?.state ?? undefined),
      // A concrete capability set replaces the last one; cancel is advertised by any object.
      cancellable:
        update.capabilities === undefined
          ? (previous?.cancellable ?? false)
          : update.capabilities?.cancel != null,
      cwd: update.cwd === undefined ? previous?.cwd : (update.cwd ?? undefined),
      configOptions: previous?.configOptions ?? [],
    };
    this.children.set(id, child);
    return this.view(id, child);
  }

  // @unit acp.subagent-settings Keep the settings a child reports (its model, effort and the like), read-only
  // The agent sends a child's settings on the child's own session as `config_option_update`. The
  // viewer shows them; the client never changes them, since the child takes no prompt from it.
  setConfigOptions(sessionId: string, configOptions: AcpConfigOption[]): void {
    const child = this.children.get(sessionId);
    if (child === undefined) return;
    this.children.set(sessionId, { ...child, configOptions });
  }

  /** Whether the child advertised a cancel, so the client may ask for one. */
  cancellable(sessionId: string): boolean {
    return this.children.get(sessionId)?.cancellable === true;
  }

  list(): AcpSubagent[] {
    return [...this.children].map(([id, child]) => this.view(id, child));
  }

  get(sessionId: string): AcpSubagent | undefined {
    const child = this.children.get(sessionId);
    return child === undefined ? undefined : this.view(sessionId, child);
  }

  // @unit acp.subagent-entry Apply a child's session update to the child's own transcript
  // A message the chat sent the child is the child's user message; a message the child sent is its
  // agent message. Chunks may come before the message that names the child's end: they wait for
  // it, then follow the message's own content in order, and a chunk after it goes straight in.
  apply(sessionId: string, update: SessionUpdate): AcpEntry | undefined {
    if (!this.children.has(sessionId)) return undefined;
    let transcript = this.transcripts.get(sessionId);
    if (transcript === undefined) {
      transcript = new Transcript();
      this.transcripts.set(sessionId, transcript);
    }
    if (update.sessionUpdate === "session_message") {
      const role = messageRole(sessionId, update);
      if (role === undefined) return undefined;
      const stream = this.streamOf(sessionId, update.messageId);
      stream.role = role;
      const blocks = [...(update.content ?? []), ...stream.early];
      stream.early = [];
      let entry: AcpEntry | undefined;
      for (const content of blocks) {
        entry = transcript.apply(chunkAs(role, update.messageId, content));
      }
      return entry;
    }
    if (update.sessionUpdate === "session_message_chunk") {
      const stream = this.streamOf(sessionId, update.messageId);
      if (stream.role === undefined) {
        stream.early.push(update.content);
        return undefined;
      }
      return transcript.apply(chunkAs(stream.role, update.messageId, update.content));
    }
    return transcript.apply(update);
  }

  private streamOf(sessionId: string, messageId: string): Stream {
    let byMessage = this.streams.get(sessionId);
    if (byMessage === undefined) {
      byMessage = new Map();
      this.streams.set(sessionId, byMessage);
    }
    let stream = byMessage.get(messageId);
    if (stream === undefined) {
      stream = { role: undefined, early: [] };
      byMessage.set(messageId, stream);
    }
    return stream;
  }

  snapshot(sessionId: string): AcpSubagentSnapshot | undefined {
    const subagent = this.get(sessionId);
    if (subagent === undefined) return undefined;
    return { subagent, entries: this.transcripts.get(sessionId)?.list() ?? [] };
  }

  // @unit acp.subagent-forget Forget every subagent when the chat's session ends
  clear(): void {
    this.children.clear();
    this.transcripts.clear();
    this.streams.clear();
  }

  private view(sessionId: string, child: Child): AcpSubagent {
    return {
      sessionId,
      parentSessionId: child.parentSessionId,
      ...(child.title === undefined ? {} : { title: child.title }),
      ...(child.description === undefined ? {} : { description: child.description }),
      ...(child.state === undefined ? {} : { state: child.state }),
      cancellable: child.cancellable,
      ...(child.cwd === undefined ? {} : { cwd: child.cwd }),
      configOptions: child.configOptions,
    };
  }
}
