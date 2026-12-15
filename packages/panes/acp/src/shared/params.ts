import { z } from "zod";
import { acpImageSchema, acpQuestionReplySchema } from "./contract/index.ts";
import { acpPaneConfigSchema } from "./pane.ts";

export const ACP_MAX_IMAGES = 4;

export const ACP_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const MAX_IMAGE_BASE64 = Math.ceil(ACP_MAX_IMAGE_BYTES / 3) * 4;

export const acpOpenParams = z.object({ workspaceId: z.string(), paneId: z.string() });

/** The earlier session a chat loads, with the directory and launch it ran in. */
export const acpLoadParams = z
  .object({ workspaceId: z.string(), paneId: z.string() })
  .extend(
    acpPaneConfigSchema
      .pick({ agent: true, backend: true, cwd: true, session: true })
      .required({ cwd: true, session: true }).shape,
  );

export const acpPromptParams = z.object({
  paneId: z.string(),
  /** May be empty when the prompt is images alone. */
  text: z.string().max(200_000),
  mentions: z.array(z.string()).max(50),
  images: z
    .array(acpImageSchema.extend({ data: z.string().min(1).max(MAX_IMAGE_BASE64) }))
    .max(ACP_MAX_IMAGES),
});

export const acpPaneParams = z.object({ paneId: z.string() });

export const acpReadImageParams = z.object({ paneId: z.string(), path: z.string() });

export const acpQueuedParams = z.object({ paneId: z.string(), queuedId: z.string() });

export const acpSubagentParams = z.object({ paneId: z.string(), sessionId: z.string() });

export const acpAnswerParams = z.object({
  paneId: z.string(),
  entryId: z.string(),
  optionId: z.string().nullable(),
});

export const acpSetModeParams = z.object({ paneId: z.string(), modeId: z.string() });

export const acpSetConfigOptionParams = z.object({
  paneId: z.string(),
  configId: z.string(),
  value: z.union([z.string(), z.boolean()]),
});

export const acpAnswerQuestionParams = z.object({
  paneId: z.string(),
  entryId: z.string(),
  reply: acpQuestionReplySchema,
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
