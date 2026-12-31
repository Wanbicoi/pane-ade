import type { SessionUpdate, ToolCallContent } from "@agentclientprotocol/sdk";
import { z } from "zod";
import {
  ACP_IMAGE_TYPES,
  type AcpEntry,
  type AcpImage,
  type AcpToolContent,
} from "../shared/contract/index.ts";
import { UI_SERVER, UI_TOOL } from "../shared/ui-catalog.ts";

type ToolEntry = Extract<AcpEntry, { kind: "tool" }>;
type MessageEntry = Extract<AcpEntry, { kind: "message" }>;
type PermissionEntry = Extract<AcpEntry, { kind: "permission" }>;
type QuestionEntry = Extract<AcpEntry, { kind: "question" }>;
type UiEntry = Extract<AcpEntry, { kind: "ui" }>;

/** The parts of a tool call or its update that say whether it is a card, and what it draws. */
interface UiCall {
  title?: string | null;
  rawInput?: unknown;
  status?: UiEntry["status"] | null;
}

/** The title Claude and Codex give a call to the card tool: `<server>: <tool>`. */
const UI_TITLE = `${UI_SERVER}: ${UI_TOOL}`;

/** The card tool's input as Claude sends it (`{ code }`) or as Codex does (`{ arguments: { code } }`). */
const uiInput = z.union([
  z.object({ code: z.string() }),
  z.object({ arguments: z.object({ code: z.string() }) }),
]);

function uiCode(rawInput: unknown): string | undefined {
  const input = uiInput.safeParse(rawInput);
  if (!input.success) return undefined;
  return "code" in input.data ? input.data.code : input.data.arguments.code;
}

/** An inter-session message as the chat has seen it so far: its two ends, and its text. */
interface LinkedMessage {
  sender: string | undefined;
  recipient: string | undefined;
  text: string;
}

interface Block {
  type: string;
  text?: string;
  data?: string | null;
  mimeType?: string | null;
  uri?: string | null;
  name?: string | null;
}

function blockImage(block: Block): AcpImage | undefined {
  const mimeType = ACP_IMAGE_TYPES.find((known) => known === block.mimeType);
  return mimeType === undefined || !block.data ? undefined : { mimeType, data: block.data };
}

/** The wire path of a `file:` URL: `file:///C:/w/a.png` is `C:/w/a.png`, with no OS separators. */
function wirePathOfFileUrl(uri: string): string {
  return decodeURIComponent(new URL(uri).pathname).replace(/^\/(?=[A-Za-z]:)/, "");
}

function linkedImage(block: Block): string | undefined {
  if (block.type !== "resource_link" || !block.uri?.startsWith("file:")) return undefined;
  if (!/\.(png|jpe?g|gif|webp)$/i.test(block.uri)) return undefined;
  const alt = (block.name ?? "").replace(/[[\]]/g, "");
  return `\n\n![${alt}](<${wirePathOfFileUrl(block.uri)}>)\n\n`;
}

function blockText(block: Block): string {
  if (block.type === "text") return block.text ?? "";
  return linkedImage(block) ?? `[${block.type}]`;
}

function toolContent(item: ToolCallContent): AcpToolContent {
  if (item.type === "diff") {
    return { type: "diff", path: item.path, oldText: item.oldText ?? null, newText: item.newText };
  }
  if (item.type === "terminal") return { type: "terminal", terminalId: item.terminalId };
  if (item.type === "session") return { type: "text", text: "[session]" };
  if (item.content.type === "image") {
    const image = blockImage(item.content);
    if (image !== undefined) return { type: "image", image };
  }
  return { type: "text", text: blockText(item.content) };
}

// @unit acp.transcript Turn the agent's session updates into transcript entries
// An entry keeps its id while it changes, so a client upserts by id. Chunks of
// one message merge into one entry; a tool call is keyed by its tool call id.
export class Transcript {
  private entries: AcpEntry[] = [];
  /** NOTE: Where each entry sits in `entries`, so a replay of thousands of updates does not scan. */
  private readonly positions = new Map<string, number>();
  private counter = 0;
  private lastMessageId: string | undefined;
  /** The inter-session messages seen so far, by message id: a patch may name only some of their fields. */
  private readonly linked = new Map<string, LinkedMessage>();

  list(): AcpEntry[] {
    return this.entries.map((entry) => structuredClone(entry));
  }

  clear(): void {
    this.entries = [];
    this.positions.clear();
    this.lastMessageId = undefined;
  }

  private upsert(entry: AcpEntry): AcpEntry {
    const at = this.positions.get(entry.id);
    if (at === undefined) {
      this.positions.set(entry.id, this.entries.length);
      this.entries.push(entry);
    } else this.entries[at] = entry;
    return structuredClone(entry);
  }

  private find(id: string): AcpEntry | undefined {
    const at = this.positions.get(id);
    return at === undefined ? undefined : this.entries[at];
  }

  /**
   * Merge a patch into an inter-session message. The entry names the subagent on the message's
   * other end, so a chat and a subagent exchange one entry; a message with no subagent on either end
   * stays out of the chat. A patch omits what it does not change; `null` clears an end.
   */
  private link(
    messageId: string,
    patch: { sender?: string | null; recipient?: string | null; text?: string },
    isChild: (sessionId: string) => boolean,
  ): AcpEntry | undefined {
    const current = this.linked.get(messageId) ?? {
      sender: undefined,
      recipient: undefined,
      text: "",
    };
    const next: LinkedMessage = {
      sender: patch.sender === undefined ? current.sender : (patch.sender ?? undefined),
      recipient: patch.recipient === undefined ? current.recipient : (patch.recipient ?? undefined),
      text: patch.text ?? current.text,
    };
    this.linked.set(messageId, next);
    if (next.recipient !== undefined && isChild(next.recipient)) {
      return this.upsert({
        kind: "subagent",
        id: `m:${messageId}`,
        sessionId: next.recipient,
        direction: "sent",
        text: next.text,
      });
    }
    if (next.sender !== undefined && isChild(next.sender)) {
      return this.upsert({
        kind: "subagent",
        id: `m:${messageId}`,
        sessionId: next.sender,
        direction: "received",
        text: next.text,
      });
    }
    return undefined;
  }

  private findTool(id: string): ToolEntry | undefined {
    const entry = this.find(id);
    return entry?.kind === "tool" ? entry : undefined;
  }

  private findUi(id: string): UiEntry | undefined {
    const entry = this.find(id);
    return entry?.kind === "ui" ? entry : undefined;
  }

  /** Whether a tool call is a call to the card tool, so its permission needs no question. */
  isUiCall(toolCallId: string, title: string | null | undefined): boolean {
    return title === UI_TITLE || this.findUi(`t:${toolCallId}`) !== undefined;
  }

  // @unit acp.ui-entry Show a call to the card tool as a card, live and on replay
  // The card is drawn from the call's input, which the agent replays with the session, so a
  // loaded chat shows its cards again. The input can stream in parts; the last whole one stays.
  private uiCall(id: string, call: UiCall): AcpEntry | undefined {
    const { title, rawInput, status } = call;
    const before = this.findUi(id);
    if (before === undefined && title !== UI_TITLE) return undefined;
    return this.upsert({
      kind: "ui",
      id,
      code: uiCode(rawInput) ?? before?.code ?? "",
      status: status ?? before?.status ?? "pending",
    });
  }

  private findPermission(id: string): PermissionEntry | undefined {
    const entry = this.find(id);
    return entry?.kind === "permission" ? entry : undefined;
  }

  /**
   * Append text to the last entry when it is a message of the same role, else start one.
   * An agent that names its messages ends one at the next id; one that does not leaves the
   * boundary to the role, so consecutive chunks of a role are one message.
   */
  addText(role: MessageEntry["role"], text: string, messageId?: string | null): AcpEntry {
    const last = this.entries.at(-1);
    const sameMessage = messageId == null || messageId === this.lastMessageId;
    if (last?.kind === "message" && last.role === role && sameMessage) {
      return this.upsert({ ...last, text: last.text + text });
    }
    this.lastMessageId = messageId ?? undefined;
    return this.startMessage(role, text);
  }

  startMessage(
    role: MessageEntry["role"],
    text: string,
    images: readonly AcpImage[] = [],
  ): AcpEntry {
    this.counter += 1;
    return this.upsert({
      kind: "message",
      id: `m${this.counter}`,
      role,
      text,
      ...(images.length === 0 ? {} : { images: [...images] }),
    });
  }

  offers(permissionId: string, optionId: string): boolean {
    return (
      this.findPermission(permissionId)?.options.some((option) => option.id === optionId) === true
    );
  }

  // @unit acp.transcript-subagent-link Show a message exchanged with a subagent as a link to its viewer
  // `isChild` says whether a session id is one of the chat's subagents. A message between the chat
  // and a subagent becomes a `subagent` entry; any other message is not shown.
  apply(
    update: SessionUpdate,
    isChild: (sessionId: string) => boolean = () => false,
  ): AcpEntry | undefined {
    switch (update.sessionUpdate) {
      case "session_message":
        return this.link(
          update.messageId,
          {
            ...(update.senderSessionId === undefined ? {} : { sender: update.senderSessionId }),
            ...(update.recipientSessionId === undefined
              ? {}
              : { recipient: update.recipientSessionId }),
            ...(update.content === undefined
              ? {}
              : { text: (update.content ?? []).map((block) => blockText(block)).join("") }),
          },
          isChild,
        );
      case "session_message_chunk":
        return this.link(
          update.messageId,
          { text: (this.linked.get(update.messageId)?.text ?? "") + blockText(update.content) },
          isChild,
        );
      case "user_message_chunk":
        return this.chunk("user", update.content, update.messageId);
      case "agent_message_chunk":
        return this.chunk("agent", update.content, update.messageId);
      case "agent_thought_chunk":
        return this.chunk("thought", update.content, update.messageId);
      case "tool_call": {
        const id = `t:${update.toolCallId}`;
        const card = this.uiCall(id, update);
        if (card !== undefined) return card;
        return this.upsert({
          kind: "tool",
          id,
          title: update.title,
          toolKind: update.kind ?? "other",
          status: update.status ?? "pending",
          content: (update.content ?? []).map((item) => toolContent(item)),
          paths: (update.locations ?? []).map((location) => location.path),
        });
      }
      case "tool_call_update": {
        const id = `t:${update.toolCallId}`;
        const card = this.uiCall(id, update);
        if (card !== undefined) return card;
        const before: ToolEntry = this.findTool(id) ?? {
          kind: "tool",
          id,
          title: update.title ?? "tool call",
          toolKind: "other",
          status: "pending",
          content: [],
          paths: [],
        };
        return this.upsert({
          ...before,
          title: update.title ?? before.title,
          toolKind: update.kind ?? before.toolKind,
          status: update.status ?? before.status,
          content: update.content
            ? update.content.map((item) => toolContent(item))
            : before.content,
          paths: update.locations
            ? update.locations.map((location) => location.path)
            : before.paths,
        });
      }
      case "plan":
        return this.upsert({
          kind: "plan",
          id: "plan",
          steps: update.entries.map((step) => ({
            text: step.content,
            status: step.status,
            priority: step.priority,
          })),
        });
      default:
        return undefined;
    }
  }

  private chunk(
    role: MessageEntry["role"],
    content: Block,
    messageId: string | null | undefined,
  ): AcpEntry {
    const image = content.type === "image" ? blockImage(content) : undefined;
    if (image === undefined) return this.addText(role, blockText(content), messageId);
    const entry = this.addText(role, "", messageId);
    if (entry.kind !== "message") return entry;
    return this.upsert({ ...entry, images: [...(entry.images ?? []), image] });
  }

  addPermission(entry: Omit<PermissionEntry, "kind">): AcpEntry {
    return this.upsert({ kind: "permission", ...entry });
  }

  resolvePermission(id: string, outcome: string): AcpEntry | undefined {
    const entry = this.findPermission(id);
    return entry ? this.upsert({ ...entry, outcome }) : undefined;
  }

  pendingPermissions(): string[] {
    return this.entries.flatMap((entry) =>
      entry.kind === "permission" && entry.outcome === undefined ? [entry.id] : [],
    );
  }

  addQuestion(entry: Omit<QuestionEntry, "kind" | "outcome" | "answers">): AcpEntry {
    return this.upsert({ kind: "question", ...entry });
  }

  resolveQuestion(
    id: string,
    outcome: NonNullable<QuestionEntry["outcome"]>,
    answers?: QuestionEntry["answers"],
  ): AcpEntry | undefined {
    const found = this.find(id);
    const entry = found?.kind === "question" ? found : undefined;
    return entry ? this.upsert({ ...entry, outcome, ...(answers ? { answers } : {}) }) : undefined;
  }
}
