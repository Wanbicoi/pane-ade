/*
 * NOTE: The agents contract: agent records and the signals that feed them. Everything
 * under this folder imports only zod, `@pane-ade/sdk` and its own files, so the
 * folder can be copied verbatim for a pane that replaces or consumes agents.
 */
import { serviceKey } from "@pane-ade/sdk";
import type { AgentsService } from "./service.ts";
import { AGENTS_CONTRACT } from "./wire.ts";

export const AGENTS = serviceKey<AgentsService>("agents", {
  contract: AGENTS_CONTRACT,
});
export { type AgentRecordView, agentRecordSchema, agentsChanged } from "./record.ts";
export type { AgentsService } from "./service.ts";
export { AGENTS_CONTRACT };
