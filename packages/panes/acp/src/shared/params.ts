import { z } from "zod";
import { acpImageSchema, acpQuestionReplySchema } from "./contract/index.ts";
import { acpPaneConfigSchema } from "./pane.ts";

export const ACP_MAX_IMAGES = 4;

export const ACP_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const MAX_IMAGE_BASE64 = Math.ceil(ACP_MAX_IMAGE_BYTES / 3) * 4;

const paneId = z.string().meta({ description: "The id of the agent chat pane." });

const workspaceId = z.string().meta({
  description:
    "The workspace whose root the agent's directory resolves against; for a dock pane, the workspace the dock follows.",
});

export const acpOpenParams = z.object({ workspaceId, paneId });

/** The earlier session a chat loads, with the directory and launch it ran in. */
export const acpLoadParams = z
  .object({ workspaceId, paneId })
  .extend(acpPaneConfigSchema.pick({ agent: true, backend: true }).shape)
  .extend({
    cwd: z.string().meta({
      description:
        "The directory the earlier session ran in, as `listSessions` reports it. A relative path resolves against the workspace root.",
    }),
    session: z.string().meta({
      description: "The id of the earlier session to load, as `listSessions` reports it.",
    }),
  });

export const acpPromptParams = z.object({
  paneId,
  text: z.string().max(200_000).meta({
    description: "The message to the agent. May be empty when the prompt is images alone.",
  }),
  mentions: z.array(z.string()).max(50).meta({
    description:
      "Files the prompt refers to, as absolute paths inside the agent's directory. Each goes to the agent as a link it can read, not as its contents. Pass `[]` for none.",
  }),
  images: z
    .array(
      acpImageSchema.extend({
        data: z
          .string()
          .min(1)
          .max(MAX_IMAGE_BASE64)
          .meta({ description: "The image bytes, base64-encoded, at most 5 MB decoded." }),
      }),
    )
    .max(ACP_MAX_IMAGES)
    .meta({
      description:
        "Up to 4 images sent as image blocks; refused unless the agent takes images. Pass `[]` for none.",
    }),
});

export const acpPaneParams = z.object({ paneId });

export const acpReadImageParams = z.object({
  paneId,
  path: z.string().meta({
    description: "Absolute path of a png, jpeg, gif or webp file inside the agent's directory.",
  }),
});

export const acpQueuedParams = z.object({
  paneId,
  queuedId: z.string().meta({
    description: "The id of a queued message, from the snapshot's `status.queued`.",
  }),
});

export const acpSubagentParams = z.object({
  paneId,
  sessionId: z.string().meta({
    description: "The subagent's session id, as the chat's agent announced it in the snapshot.",
  }),
});

export const acpAnswerParams = z.object({
  paneId,
  entryId: z.string().meta({
    description: "The id of a waiting `permission` entry in the snapshot's transcript.",
  }),
  optionId: z.string().nullable().meta({
    description: "The id of one of the entry's options, or `null` to cancel the prompt.",
  }),
});

export const acpSetModeParams = z.object({
  paneId,
  modeId: z.string().meta({ description: "The id of a mode from the snapshot's `modes`." }),
});

export const acpSetConfigOptionParams = z.object({
  paneId,
  configId: z.string().meta({
    description: "The id of an option from the snapshot's `configOptions`, for example `model`.",
  }),
  value: z.union([z.string(), z.boolean()]).meta({
    description: "A value id the option offers, or a boolean for an on/off option.",
  }),
});

export const acpAnswerQuestionParams = z.object({
  paneId,
  entryId: z.string().meta({
    description: "The id of a waiting `question` entry in the snapshot's transcript.",
  }),
  reply: acpQuestionReplySchema.meta({
    description:
      '`{ action: "accept", answers }` with one answer per field key (a string, a list of strings or a boolean), or `{ action: "decline" }`.',
  }),
});

export type AcpOpenParams = z.infer<typeof acpOpenParams>;
export type AcpLoadParams = z.infer<typeof acpLoadParams>;
export type AcpPromptParams = z.infer<typeof acpPromptParams>;
export type AcpPaneParams = z.infer<typeof acpPaneParams>;
export type AcpReadImageParams = z.infer<typeof acpReadImageParams>;
export type AcpQueuedParams = z.infer<typeof acpQueuedParams>;
export type AcpAnswerParams = z.infer<typeof acpAnswerParams>;
export type AcpAnswerQuestionParams = z.infer<typeof acpAnswerQuestionParams>;
export type AcpSetModeParams = z.infer<typeof acpSetModeParams>;
export type AcpSetConfigOptionParams = z.infer<typeof acpSetConfigOptionParams>;
export type AcpSubagentParams = z.infer<typeof acpSubagentParams>;
