/*
 * NOTE: The ACP contract: the service other panes may call and the value types it
 * trades in. Everything under this folder imports only zod, `@pane-ade/sdk` and its
 * own files, so the folder can be copied verbatim for a pane that replaces
 * or consumes ACP.
 */
import { serviceKey } from "@pane-ade/sdk";
import type { AcpService } from "./service.ts";
import { ACP_CONTRACT } from "./wire.ts";

export const ACP = serviceKey<AcpService>("acp", { contract: ACP_CONTRACT });
export type { AcpService } from "./service.ts";
export type {
  AcpAgent,
  AcpAnswerValue,
  AcpBackend,
  AcpCommand,
  AcpCommandKind,
  AcpConfigOption,
  AcpConfigValue,
  AcpEntry,
  AcpForkedSession,
  AcpImage,
  AcpModes,
  AcpOpenOptions,
  AcpQuestionField,
  AcpQuestionReply,
  AcpSessionInfo,
  AcpSnapshot,
  AcpStatus,
  AcpSubagent,
  AcpSubagentSnapshot,
  AcpToolContent,
  AcpUsage,
} from "./types.ts";
export {
  ACP_IMAGE_TYPES,
  acpAgentSchema,
  acpCommandSchema,
  acpConfigOptionSchema,
  acpConfigValueSchema,
  acpEntrySchema,
  acpForkedSessionSchema,
  acpImageSchema,
  acpModesSchema,
  acpOptionValuesSchema,
  acpQuestionReplySchema,
  acpSessionInfoSchema,
  acpSnapshotSchema,
  acpStatusSchema,
  acpSubagentSchema,
  acpSubagentSnapshotSchema,
  acpUsageSchema,
} from "./types.ts";
export { ACP_CONTRACT };
