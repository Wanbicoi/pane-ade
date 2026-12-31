import { z } from "zod";

/** The process that speaks ACP for one pane. */
const acpBackendSchema = z.object({
  command: z.string(),
  args: z.array(z.string()),
  env: z.record(z.string(), z.string()),
});

export type AcpBackend = z.infer<typeof acpBackendSchema>;

/** The agents pane-ade bundles an adapter for. */
export const acpAgentSchema = z.enum(["claude", "codex"]);

export type AcpAgent = z.infer<typeof acpAgentSchema>;

/** The value an agent option holds: a select's value id, or a boolean option's state. */
export const acpOptionValuesSchema = z.record(z.string(), z.union([z.string(), z.boolean()]));

export const acpOpenOptionsSchema = z.object({
  /** The workspace the pane lives in. */
  workspaceId: z.string(),
  cwd: z.string(),
  /** An earlier session to continue when the pane has none of its own yet. */
  session: z.string().optional(),
  /** Null means the bundled adapter of `agent` on this machine, or its installed name on another host. */
  backend: acpBackendSchema.nullable(),
  /** Which bundled adapter runs when `backend` is null; omitted is `claude`. */
  agent: acpAgentSchema.optional(),
  /**
   * The host the agent runs on. Omitted, or `local`, is this server's own user; any other name
   * is a configured host, and `cwd` is a path on it.
   */
  host: z.string().optional(),
  /** Send `continue` when a stored session was mid-turn at the last stop and the agent loads it. */
  autoContinue: z.boolean().optional(),
  /** The value each option to select once the session starts, keyed by option id. */
  options: acpOptionValuesSchema.optional(),
  /** False starts the session without the card tool and its rule; omitted is on. */
  cards: z.boolean().optional(),
});

export type AcpOpenOptions = z.infer<typeof acpOpenOptionsSchema>;

/** A message written while a turn ran, waiting for its turn to be sent. */
const acpQueuedSchema = z.object({ id: z.string(), text: z.string() });

export const acpStatusSchema = z.object({
  state: z.enum(["starting", "ready", "busy", "error", "closed"]),
  /** Why the session is in `error`. */
  error: z.string().optional(),
  sessionId: z.string().optional(),
  /** True when the session continued an earlier one (`session/load`). */
  resumed: z.boolean(),
  /** True when the agent can list its earlier sessions (`session/list`). */
  canList: z.boolean().optional(),
  /** True when the agent takes images in a prompt (`promptCapabilities.image`). */
  canImage: z.boolean().optional(),
  /** True when the agent can fork a session into a new one (`session/fork`). */
  canFork: z.boolean().optional(),
  /** True when the agent takes MCP servers over this connection, so the chat can offer cards. */
  canCards: z.boolean().optional(),
  agent: z.string().optional(),
  /** The session's name, from the agent's `session_info_update`; none until it sends one. */
  title: z.string().optional(),
  /** Messages waiting for the running turn to end, oldest first; they are sent one by one. */
  queued: z.array(acpQueuedSchema).optional(),
});

export type AcpStatus = z.infer<typeof acpStatusSchema>;

/** The image types an agent is sent: bytes encoded as base64. */
export const ACP_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** The bytes of an image an agent or tool returned. */
export const acpImageSchema = z.object({
  mimeType: z.enum(ACP_IMAGE_TYPES),
  data: z.string(),
});

export type AcpImage = z.infer<typeof acpImageSchema>;

const toolContentSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("image"), image: acpImageSchema }),
  z.object({
    type: z.literal("diff"),
    path: z.string(),
    oldText: z.string().nullable(),
    newText: z.string(),
  }),
  z.object({
    type: z.literal("terminal"),
    terminalId: z.string(),
  }),
]);

export type AcpToolContent = z.infer<typeof toolContentSchema>;

const messageEntrySchema = z.object({
  kind: z.literal("message"),
  id: z.string(),
  role: z.enum(["user", "agent", "thought", "error"]),
  text: z.string(),
  /** The images the user sent with the message. */
  images: z.array(acpImageSchema).optional(),
});

const toolEntrySchema = z.object({
  kind: z.literal("tool"),
  id: z.string(),
  title: z.string(),
  toolKind: z.string(),
  status: z.enum(["pending", "in_progress", "completed", "failed"]),
  content: z.array(toolContentSchema),
  paths: z.array(z.string()),
});

const planEntrySchema = z.object({
  kind: z.literal("plan"),
  id: z.string(),
  steps: z.array(
    z.object({
      text: z.string(),
      status: z.enum(["pending", "in_progress", "completed"]),
      priority: z.enum(["high", "medium", "low"]),
    }),
  ),
});

const permissionEntrySchema = z.object({
  kind: z.literal("permission"),
  id: z.string(),
  title: z.string(),
  options: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]),
    }),
  ),
  /** The option the user picked; `cancelled` when the turn ended first. Absent while it waits. */
  outcome: z.string().optional(),
});

/** What one question field holds: a pick, a list of picks, text, or a yes or no. */
const answerValueSchema = z.union([z.string(), z.array(z.string()), z.boolean()]);

/** What one question field holds once answered. */
export type AcpAnswerValue = z.infer<typeof answerValueSchema>;

const questionFieldSchema = z.object({
  /** The key the answer goes under. */
  key: z.string(),
  label: z.string(),
  description: z.string().optional(),
  /** `choice` takes one of `options`, `multi` any of them, `text` free text, `boolean` yes or no. */
  kind: z.enum(["choice", "multi", "text", "boolean"]),
  /** Free text that must be a number. */
  numeric: z.boolean(),
  options: z.array(
    z.object({ value: z.string(), label: z.string(), description: z.string().optional() }),
  ),
  required: z.boolean(),
});

export type AcpQuestionField = z.infer<typeof questionFieldSchema>;

/** The agent asks the user something: the question tool, or a form an MCP server wants filled. */
const questionEntrySchema = z.object({
  kind: z.literal("question"),
  id: z.string(),
  message: z.string(),
  fields: z.array(questionFieldSchema),
  /** How it ended; absent while it waits for the user. */
  outcome: z.enum(["answered", "declined", "cancelled"]).optional(),
  /** The answers given, by field key, once answered. */
  answers: z.record(z.string(), answerValueSchema).optional(),
});

/** What the user sends back for a question: the answers, or a refusal to answer. */
export const acpQuestionReplySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept"), answers: z.record(z.string(), answerValueSchema) }),
  z.object({ action: z.literal("decline") }),
]);

export type AcpQuestionReply = z.infer<typeof acpQuestionReplySchema>;

/**
 * A message the chat exchanges with one of its subagents: the prompt it sent the subagent, or the
 * reply the subagent wrote back. The subagent's own transcript is in its viewer, not here.
 */
const subagentLinkEntrySchema = z.object({
  kind: z.literal("subagent"),
  id: z.string(),
  /** The child session the message went to or came from. */
  sessionId: z.string(),
  /** `sent` when the chat wrote to the subagent, `received` when the subagent wrote back. */
  direction: z.enum(["sent", "received"]),
  text: z.string(),
});

/**
 * A card the agent showed with the card tool: its OpenUI Lang program, which the server checked
 * before the agent heard it was shown. The status is the tool call's; only a completed one is drawn.
 */
const uiEntrySchema = z.object({
  kind: z.literal("ui"),
  id: z.string(),
  code: z.string(),
  status: z.enum(["pending", "in_progress", "completed", "failed"]),
});

/** One row of a pane's transcript. An entry keeps its `id` while it changes, so a client upserts. */
export const acpEntrySchema = z.discriminatedUnion("kind", [
  messageEntrySchema,
  toolEntrySchema,
  planEntrySchema,
  permissionEntrySchema,
  questionEntrySchema,
  subagentLinkEntrySchema,
  uiEntrySchema,
]);

export type AcpEntry = z.infer<typeof acpEntrySchema>;

/** What a `/name` is. ACP does not say, so the server works it out. */
export const acpCommandKindSchema = z.enum(["command", "skill", "mcp"]);

export type AcpCommandKind = z.infer<typeof acpCommandKindSchema>;

/** A command or skill the agent offers, typed as `/name` in the composer. */
export const acpCommandSchema = z.object({
  name: z.string(),
  kind: acpCommandKindSchema,
  description: z.string(),
  /** What follows the name, when the command takes input. */
  hint: z.string().optional(),
});

export type AcpCommand = z.infer<typeof acpCommandSchema>;

/** The modes an agent can run in (default, plan, accept edits ...) and the one it is in. */
export const acpModesSchema = z.object({
  current: z.string(),
  available: z.array(
    z.object({ id: z.string(), name: z.string(), description: z.string().optional() }),
  ),
});

export type AcpModes = z.infer<typeof acpModesSchema>;

/** One value a session config option offers. */
export const acpConfigValueSchema = z.object({
  value: z.string(),
  name: z.string(),
  description: z.string().optional(),
});

export type AcpConfigValue = z.infer<typeof acpConfigValueSchema>;

/**
 * One setting the agent offers for its session (model, effort, mode ...) and the value it
 * holds. A select option's values arrive in the agent's order, groups flattened.
 */
const acpConfigOptionBase = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  /** ACP's UX hint: `model`, `model_config`, `thought_level`, `mode`; agents may leave it out. */
  category: z.string().optional(),
});

export const acpConfigOptionSchema = z.discriminatedUnion("type", [
  acpConfigOptionBase.extend({
    type: z.literal("select"),
    current: z.string(),
    /** The values the agent offers, in its order. */
    values: z.array(acpConfigValueSchema),
  }),
  acpConfigOptionBase.extend({
    type: z.literal("boolean"),
    current: z.boolean(),
  }),
]);

export type AcpConfigOption = z.infer<typeof acpConfigOptionSchema>;

/** How much of the agent's context window is in use: tokens now, and the window's size. */
export const acpUsageSchema = z.object({
  used: z.number(),
  size: z.number(),
});

export type AcpUsage = z.infer<typeof acpUsageSchema>;

/** An earlier session the agent can load: its id, the directory it ran in, a title if it has one, and when it last changed. */
export const acpSessionInfoSchema = z.object({
  sessionId: z.string(),
  /** The directory the session was started in; loading it needs the same one. */
  cwd: z.string(),
  title: z.string().optional(),
  /** ISO 8601, as the agent reports it. */
  updatedAt: z.string().optional(),
});

export type AcpSessionInfo = z.infer<typeof acpSessionInfoSchema>;

/** The session a fork made: a copy of the chat's history, in the directory the chat ran in. */
export const acpForkedSessionSchema = z.object({ sessionId: z.string(), cwd: z.string() });

export type AcpForkedSession = z.infer<typeof acpForkedSessionSchema>;

/**
 * A subagent session the agent runs for a chat: a child the agent announced with `subagent_update`.
 * The client only watches it; `cancellable` says whether the child advertised a cancel.
 */
export const acpSubagentSchema = z.object({
  sessionId: z.string(),
  /** The session that announced it: the chat's own session, or another subagent's. */
  parentSessionId: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  /** The child's foreground state as the agent reports it: `running`, `idle`, `requires_action` or `unknown`. */
  state: z.string().optional(),
  /** True when the child advertised that its work can be cancelled. */
  cancellable: z.boolean(),
  cwd: z.string().optional(),
  /** The child's own settings (model, effort and the like), as the agent reports them. The viewer shows them read-only. */
  configOptions: z.array(acpConfigOptionSchema),
});

export type AcpSubagent = z.infer<typeof acpSubagentSchema>;

/** A subagent and its transcript, read on its own. */
export const acpSubagentSnapshotSchema = z.object({
  subagent: acpSubagentSchema,
  entries: z.array(acpEntrySchema),
});

export type AcpSubagentSnapshot = z.infer<typeof acpSubagentSnapshotSchema>;

export const acpSnapshotSchema = z.object({
  status: acpStatusSchema,
  entries: z.array(acpEntrySchema),
  commands: z.array(acpCommandSchema),
  /** Null when the agent has no modes to choose from. */
  modes: acpModesSchema.nullable(),
  /** The settings the agent offers for this session, in its own order; empty when it offers none. */
  configOptions: z.array(acpConfigOptionSchema),
  /** Null until the agent reports its context usage; not every agent does. */
  usage: acpUsageSchema.nullable(),
  /** The subagents the agent announced for this chat; empty when it runs none. */
  subagents: z.array(acpSubagentSchema),
});

export type AcpSnapshot = z.infer<typeof acpSnapshotSchema>;
