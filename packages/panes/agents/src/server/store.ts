import { agentKindSchema, agentStateSchema } from "@pane-ade/contracts/terminal";
import type { Kysely } from "kysely";
import { z } from "zod";

/*
 * NOTE: One persisted row. The schema is the source of truth for the table type, so
 * the read in `service.ts` and the write in `handleReport` agree on what a
 * stored record holds.
 */
const agentRecordRowSchema = z.object({
  id: z.string(),
  pane_id: z.string(),
  record_id: z.string().nullable(),
  app: z.string().nullable(),
  title: z.string().nullable(),
  msg: z.string().nullable(),
  kind: agentKindSchema.nullable(),
  progress: z.number().nullable(),
  state: agentStateSchema,
  first_seen_at: z.number(),
  last_seen_at: z.number(),
});

export type AgentRecordRow = z.infer<typeof agentRecordRowSchema>;

export type AgentDbSchema = { agent_records: AgentRecordRow };

export type AgentDb = Kysely<AgentDbSchema>;

// @unit agent.parse-record-row Parse a persisted agent row, or reject one this version cannot read
export function parseAgentRecordRow(raw: unknown): AgentRecordRow | null {
  const result = agentRecordRowSchema.safeParse(raw);
  return result.success ? result.data : null;
}
