import { z } from "zod";

/** The agent reporting vocabulary the terminal's OSC 7501 parser emits. */
export const agentStateSchema = z.enum(["idle", "working", "blocked", "done", "error"]);
export const agentKindSchema = z.enum(["permission", "question", "auth"]);

export const reportStateSchema = z.union([agentStateSchema, z.literal("clear")]);

export const oscReportSchema = z.object({
  state: reportStateSchema,
  id: z.string().optional(),
  kind: agentKindSchema.optional(),
  app: z.string().optional(),
  title: z.string().optional(),
  msg: z.string().optional(),
  progress: z.number().optional(),
});

export type AgentState = z.infer<typeof agentStateSchema>;
export type OscReport = z.infer<typeof oscReportSchema>;
