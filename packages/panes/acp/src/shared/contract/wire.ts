import { defineContract } from "@pane-ade/sdk";
import { z } from "zod";
import {
  acpCommandSchema,
  acpConfigOptionSchema,
  acpEntrySchema,
  acpForkedSessionSchema,
  acpImageSchema,
  acpModesSchema,
  acpOpenOptionsSchema,
  acpQuestionReplySchema,
  acpSessionInfoSchema,
  acpSnapshotSchema,
  acpStatusSchema,
  acpSubagentSchema,
  acpSubagentSnapshotSchema,
  acpUsageSchema,
} from "./types.ts";

const pane = z.tuple([z.string()]);
const none = z.null();

/**
 * The ACP service as it crosses a process boundary. One session per pane id.
 * Events from the provider arrive in emit order across all six streams.
 * Bump `minor` for additions, `major` for breaks.
 */
export const ACP_CONTRACT = defineContract({
  id: "acp",
  version: { major: 4, minor: 7 },
  methods: {
    /** Fork the chat's session into a copy the caller opens in a new chat; refused when the agent cannot fork. */
    fork: { params: pane, result: acpForkedSessionSchema },
    /** The agent's earlier sessions in every directory, newest first; empty when it cannot list. */
    listSessions: { params: pane, result: z.array(acpSessionInfoSchema) },
    open: { params: z.tuple([z.string(), acpOpenOptionsSchema]), result: acpSnapshotSchema },
    restart: { params: z.tuple([z.string(), acpOpenOptionsSchema]), result: acpSnapshotSchema },
    reopen: { params: z.tuple([z.string(), acpOpenOptionsSchema]), result: acpSnapshotSchema },
    load: { params: z.tuple([z.string(), acpOpenOptionsSchema]), result: acpSnapshotSchema },
    snapshot: { params: pane, result: acpSnapshotSchema.nullable() },
    /** The third parameter is the files the user mentioned, as absolute paths; the fourth the images pasted. */
    prompt: {
      params: z.tuple([z.string(), z.string(), z.array(z.string()), z.array(acpImageSchema)]),
      result: none,
    },
    cancel: { params: pane, result: none },
    unqueue: { params: z.tuple([z.string(), z.string()]), result: none },
    sendNow: { params: z.tuple([z.string(), z.string()]), result: none },
    answer: {
      params: z.tuple([z.string(), z.string(), z.string().nullable()]),
      result: none,
    },
    /** Switch the agent to one of the modes it offered. */
    setMode: { params: z.tuple([z.string(), z.string()]), result: none },
    /** Set one of the session options the agent offered. */
    setConfigOption: {
      params: z.tuple([z.string(), z.string(), z.union([z.string(), z.boolean()])]),
      result: none,
    },
    /** Answer or decline a question entry the agent asked. */
    answerQuestion: {
      params: z.tuple([z.string(), z.string(), acpQuestionReplySchema]),
      result: none,
    },
    /** The bytes of an image file in the agent's directory; refused outside it or past the size cap. */
    readImage: { params: z.tuple([z.string(), z.string()]), result: acpImageSchema },
    /** A subagent the chat's agent announced, with its transcript. */
    subagent: {
      params: z.tuple([z.string(), z.string()]),
      result: acpSubagentSnapshotSchema.nullable(),
    },
    /** Ask a subagent to stop its work; refused unless it advertised a cancel. */
    cancelSubagent: { params: z.tuple([z.string(), z.string()]), result: none },
    close: { params: pane, result: none },
  },
  events: {
    entry: {
      subscribe: "onEntry",
      payload: z.object({ paneId: z.string(), entry: acpEntrySchema }),
    },
    status: {
      subscribe: "onStatus",
      payload: z.object({ paneId: z.string(), status: acpStatusSchema }),
    },
    commands: {
      subscribe: "onCommands",
      payload: z.object({ paneId: z.string(), commands: z.array(acpCommandSchema) }),
    },
    modes: {
      subscribe: "onModes",
      payload: z.object({ paneId: z.string(), modes: acpModesSchema.nullable() }),
    },
    configOptions: {
      subscribe: "onConfigOptions",
      payload: z.object({ paneId: z.string(), configOptions: z.array(acpConfigOptionSchema) }),
    },
    usage: {
      subscribe: "onUsage",
      payload: z.object({ paneId: z.string(), usage: acpUsageSchema.nullable() }),
    },
    entries: {
      subscribe: "onEntries",
      payload: z.object({ paneId: z.string(), entries: z.array(acpEntrySchema) }),
    },
    subagents: {
      subscribe: "onSubagents",
      payload: z.object({ paneId: z.string(), subagents: z.array(acpSubagentSchema) }),
    },
    subagentEntry: {
      subscribe: "onSubagentEntry",
      payload: z.object({ paneId: z.string(), sessionId: z.string(), entry: acpEntrySchema }),
    },
  },
});
