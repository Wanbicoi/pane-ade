import { agentKindSchema, agentStateSchema } from "@pane-ade/contracts/terminal";
import { z } from "zod";

export const agentRecordSchema = z.object({
  id: z.string(),
  paneId: z.string(),
  recordId: z.string().nullable(),
  app: z.string().nullable(),
  title: z.string().nullable(),
  msg: z.string().nullable(),
  kind: agentKindSchema.nullable(),
  progress: z.number().int().min(0).max(100).nullable(),
  state: agentStateSchema,
  firstSeenAt: z.number(),
  lastSeenAt: z.number(),
});

export type AgentRecordView = z.infer<typeof agentRecordSchema>;

/** Pane-owned push: the full agent list, sent whenever it changes. */
export const agentsChanged = z.object({ agents: z.array(agentRecordSchema) });
